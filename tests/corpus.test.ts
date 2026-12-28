import { describe, expect, it } from "vitest";
import { parseReceiptText } from "../src/lib/parser";

// Realistic Singapore receipt texts. Each row pins merchant, date and total, so a change to one parser
// heuristic that breaks another shows up here. Dates are DMY and "today" is fixed.
const TODAY = "2026-03-20";

interface Case {
  name: string;
  merchant: RegExp;
  date: string;
  total: number;
  text: string;
}

const corpus: Case[] = [
  {
    name: "NTUC FairPrice: GST reg no, Ref 12.05.24, card last four, NETS",
    merchant: /fairprice/i,
    date: "2026-03-14",
    total: 1570,
    text: `NTUC FairPrice
FairPrice Xtra Jurong Point
1 Jurong West Central 2 #B1-12
Singapore 648886
Tel: 6123 4567
GST Reg No: M2-0012345-6
Tax Invoice
14/03/2026 18:22 Stn 04 Txn 1234
Milk Fresh 1L          3.20
Bread Wholemeal        2.50
2 x Eggs 10s 2.85      5.70
Tissue 4pk             4.30
Subtotal              15.70
Rounding               0.00
Total                 15.70
GST 9% included        1.30
NETS                  15.70
Card **** 1234
Linkpoints earned 15
Ref 12.05.24`,
  },
  {
    name: "Starbucks: named-month date, Visa last four",
    merchant: /starbucks/i,
    date: "2026-03-14",
    total: 1940,
    text: `STARBUCKS COFFEE
ION Orchard #B1-03
Tel: 6735 1234
GST Reg: 200012345A
Check #2156     14-Mar-2026 08:15
1 Grande Latte          7.90
1 Iced Americano        6.50
1 Butter Croissant      5.00
Total                  19.40
GST 9% incl             1.60
Visa ****1234          19.40`,
  },
  {
    name: "Grab ride: GrabPay and a promo",
    merchant: /grab/i,
    date: "2026-03-12",
    total: 1120,
    text: `Grab
Thanks for riding with Grab!
Date: 12 Mar 2026, 19:05
Booking Code: A-7XYZ123
Trip fare   S$12.50
Platform fee S$0.70
Promo -S$2.00
Total S$11.20
Paid by GrabPay Wallet S$11.20`,
  },
  {
    name: "Kopitiam: cash sale with no date",
    merchant: /kopitiam/i,
    date: TODAY,
    total: 530,
    text: `KOPITIAM
Chicken Rice 3.50
Iced Teh 1.80
Total 5.30
Cash 10.00
Change 4.70`,
  },
  {
    name: "Hawker stall: dot leaders",
    merchant: /maxwell|tian/i,
    date: "2026-03-18",
    total: 600,
    text: `Tian Tian Chicken Rice
Maxwell Food Centre
18/03/2026
Chicken Rice......5.00
Soup..............1.00
Total..............6.00`,
  },
  {
    name: "Din Tai Fung: service charge and GST",
    merchant: /din tai fung/i,
    date: "2026-03-08",
    total: 4952,
    text: `Din Tai Fung
Paragon #B1-03
Date: 08/03/2026  Table 12  Pax 4
1 Xiao Long Bao 10pcs    10.80
2 Fried Rice Pork  2 x 9.50  19.00
1 Cucumber Salad          5.50
3 Jasmine Tea             6.00
Subtotal                 41.30
Service Charge 10%        4.13
GST 9%                    4.09
Total                    49.52
Visa ****5678            49.52`,
  },
  {
    name: "Jumbo: split bill with three payment lines",
    merchant: /jumbo/i,
    date: "2026-03-07",
    total: 17985,
    text: `Jumbo Seafood
Date 07/03/2026
Chilli Crab 78.00
Black Pepper Crab 72.00
Subtotal 150.00
Svc 10% 15.00
GST 9% 14.85
Total 179.85
Split 3 ways
Per person 59.95
Paid Visa 59.95
Paid Visa 59.95
Paid Visa 59.95`,
  },
  {
    name: "Steakhouse: quantity before a three-digit price",
    merchant: /steak/i,
    date: "2026-03-05",
    total: 27000,
    text: `Wolfgang Steakhouse
Date: 05/03/2026
Wagyu Steak 1 120.00
Wine 2 150.00
Subtotal 270.00
Total 270.00`,
  },
  {
    name: "BreadTalk: Total Inc GST wording",
    merchant: /breadtalk/i,
    date: "2026-03-11",
    total: 1090,
    text: `BreadTalk
11/03/2026
Floss Bun 3.50
Cake 7.40
Total Inc GST 10.90
GST 0.90
Cash 20.00`,
  },
  {
    name: "Watsons: TOTAL (GST 9%) header style",
    merchant: /watsons/i,
    date: "2026-03-13",
    total: 2180,
    text: `Watsons
13/03/2026
Vitamin C 21.80
TOTAL (GST 9%) 21.80
NETS 21.80`,
  },
  {
    name: "Guardian: phone number, PayNow, member points",
    merchant: /guardian/i,
    date: "2026-03-16",
    total: 3470,
    text: `Guardian Pharmacy
Hotline 1800 123 4567
16-03-2026 10:20
Panadol 12.90
Plaster 4.80
Lozenges 17.00
Total 34.70
PayNow 34.70
Member pts 34`,
  },
  {
    name: "Don Don Donki: space thousands on a total line",
    merchant: /donki/i,
    date: "2026-03-17",
    total: 120050,
    text: `Don Don Donki
17/03/2026
Rice Cooker S$1 200.50
Total 1 200.50
Visa 1 200.50`,
  },
  {
    name: "Pizza Express: voucher expiry date is not the purchase date",
    merchant: /pizza/i,
    date: "2026-03-14",
    total: 2500,
    text: `Pizza Express
14/03/2026
2 Marinara 12.50
Total 25.00
Voucher valid until 31/12/2026`,
  },
  {
    name: "GrabFood: delivery and platform fees",
    merchant: /grab/i,
    date: "2026-03-20",
    total: 1850,
    text: `GrabFood
20 Mar 2026
McDonald's Big Mac Meal 9.90
Fries Large 4.50
Delivery fee 3.50
Platform fee 0.60
Total S$18.50`,
  },
];

describe("receipt corpus", () => {
  it.each(corpus)("$name", ({ text, merchant, date, total }) => {
    const r = parseReceiptText(text, { today: TODAY });
    expect(r.merchant.value).toMatch(merchant);
    expect(r.date.value).toBe(date);
    expect(r.total.value).toBe(total);
    expect(r.total.how).not.toMatch(/Largest/);
  });
});
