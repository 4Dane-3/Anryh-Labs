# CSV call list prompt

Paste this into Claude or ChatGPT along with your raw list (copied from Google Maps, RealSelf, a spreadsheet, or a chat). It returns a CSV that imports into **Admin → Clients → Import CSV** with every column matched by itself, so you just press Import.

Headers that fill the built-in fields: **Company, Contact, Email, Phone, Industry, Status, Note**. City, State and Website become their own columns the first time, and match those columns on every import after that. Duplicates (same email or phone, or the same company and contact when there's neither) are skipped, so re-importing a list is safe.

You can also download a blank template from the import window ("Download template").

---

## The prompt

```
Turn the list below into a CSV for my CRM import. Follow these rules exactly.

Output:
- Only the CSV, inside one code block. No commentary before or after.
- First line is exactly this header:
Company,Contact,Email,Phone,Industry,Status,City,State,Website,Note
- One row per business. Wrap any value that contains a comma or a quote in double quotes, and double any quotes inside it.

Columns:
- Company: the business name as it's publicly listed.
- Contact: the person to ask for (owner, doctor, practice manager), only if the list names one. Otherwise leave it blank.
- Email: only an email that appears in the list. Never guess or build one.
- Phone: format as (206) 555-0142. Only a number that appears in the list. Never guess one.
- Industry: use exactly one of: Roofing, Hair transplant clinic, Insurance, Med spa, Dental, Home services, Other. [DEFAULT INDUSTRY: Hair transplant clinic]
- Status: always lead.
- City and State: the city, and the two-letter state code (WA, OR).
- Website: the domain only, like examplehair.com, without https:// or www.
- Note: one short line I can use on the call, from facts in the list only: what kind of business it is (independent, part of a chain, a plastic surgery practice that also does transplants), the procedures it lists, and the address. Add "CHAIN" at the start if it's a national chain (HairClub, Bosley, Ideal Image and similar).

Rules:
- Never invent anything. If a field isn't in the list, leave it blank.
- If the same business appears twice (same name or same phone), keep one row and merge what's known.
- Leave out anything that isn't a business I could call (directory pages, articles, ads).

Here's the list:
[PASTE YOUR LIST HERE]
```

---

## Tips
- Change `[DEFAULT INDUSTRY: …]` to Roofing when the list is roofers.
- For a call list from a search Claude did for you, ask "Put those clinics in the CSV format from my call list prompt" in the same chat.
- Check the phone numbers on the clinic's own website before calling. Directory listings go out of date.
