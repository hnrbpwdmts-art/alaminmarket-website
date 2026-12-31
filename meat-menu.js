/* =====================================================================
   MEAT ORDER MENU — used by the "Order meat" page (order/index.html)
   ---------------------------------------------------------------------
   Categories -> items -> choices. Keep the quotes and commas as they are.
   A category can have a "note" shown above its items.

   Each item:
     name:     what the customer sees, e.g. "Whole Chicken"
     note:     optional short line shown under the name, e.g. "Skinless"
     image:    optional photo, e.g. "images/meat/whole-chicken.jpg" (square photos
               look best). Items without a photo show a simple drawing.
     price:    price, e.g. 4.99. Use null to show "Price coming soon".
     priceUnit: what the price is for: "lb" or "each"
     priceChoice, prices: when the price depends on a choice, e.g.
               priceChoice: "Fat", prices: { "With fat": 6.99, "Without fat": 7.99 }
     unit:     how customers choose the amount: "lb" (by weight) or
               "each" (by count, e.g. number of chickens)
     units:    to let customers choose, list both, e.g. ["lb", "each"]
               (the first one is selected to start)
     countName: for "each" items, e.g. ["chicken", "chickens"]
     avgWeight: for items priced per lb but ordered by count: the average
               weight of one, in lb, used for the estimated total.
               Leave it out to show "priced by weight" instead.
     min, step: smallest amount and how much each + / - press adds
     days:     days it can be picked up or delivered, e.g. ["Sat", "Sun"].
               Leave it out to allow every day.
     choices:  the questions asked, in order, e.g. ["Skin", "Cut"]
     Every item should offer an uncut option, e.g. "Whole (no cutting)".
     hidden:   true = sold out / not shown on the website (staff page Menu tab)
     until:    "YYYY-MM-DD" = seasonal, shown through that date
     combos:   which answers go together. Each block allows every mix of
               the answers listed in it. Only combinations listed in a
               block can be ordered.
   ===================================================================== */

window.MEAT_MENU = {

  /* Orders sent by text go to this number (digits only, with country code 1).
     It must be a mobile number that can receive texts. */
  textNumber: "14245273540",

  /* Orders sent by WhatsApp go to the WhatsApp number in site-config.js. */

  orderPrefix: "A",          // order numbers look like A1112-482

  /* Meat is weighed after cutting, so the estimate customers see adds this
     much extra on by-weight items (0.10 = 10%), rounded up to the next dollar.
     They still pay only for the actual weight. Set 0 to turn it off. */
  weightAllowance: 0.10,

  /* Every order sent is also saved to your Google Sheet. Paste the web app
     link from the setup guide (backend/README.md) between the quotes.
     Leave "" to turn saving off. */
  /* Orders from the "Submit order" button go here (saved to the sheet and
     emailed to the store). Don't change unless told to. */
  submitUrl: "/api/order",

  orderLogUrl: "https://script.google.com/macros/s/AKfycby6T80ltjKTV6QB8qJdACKgMUqqd8JmxJ3Dn1SM1lIZ0UjAnUIwPqDmZDysoaJ-v14r/exec",

  pickup: {
    enabled: true,
    /* Time windows must end by 7 PM (meat counter closes). For today, a
       window disappears 1 hour before it ends, so the last same-day order is 6 PM. */
    times: ["10 AM–12 PM", "12–3 PM", "3–5 PM", "5–7 PM"],
    fridayTimes: ["10 AM–12 PM", "1:15–3 PM", "3–5 PM", "5–7 PM"]   // closed 12:15–1:15 for prayer
  },

  delivery: {
    enabled: true,           // false = pickup only
    times: ["12–3 PM", "3–5 PM", "5–7 PM"],
    fridayTimes: ["1:15–3 PM", "3–5 PM", "5–7 PM"],
    /* Shown when a live delivery price isn't available. */
    note: "We'll text you the delivery fee together with your total.",
    /* Shown when the address is inside our delivery area but outside the
       area Uber covers. The order can still be sent. */
    manualNote: "This address is a little outside our usual delivery area, but we can still deliver to you. Send your order, and someone from our store will contact you with a delivery quote before we confirm it.",
    /* Live delivery prices from Uber Direct (works once the site is on
       Cloudflare and the Uber keys are added there). Leave "" to turn off. */
    quoteUrl: "/api/delivery-quote",
    /* Address suggestions as the customer types. Leave "" to turn off. */
    suggestUrl: "/api/address-suggest",
    /* Shown to customers. The limit itself is set on the server
       (MAX_DELIVERY_MILES in Cloudflare, default 40). */
    maxMiles: 40,
    /* The estimate shown is Uber's price plus this cushion, rounded up to the
       next dollar, so it's the most a customer would pay for delivery. */
    cushion: 0,
    minimumOrder: 40          // smallest estimated order for delivery, in dollars
  },

  /* Packing choices offered on every item (customers pick one).
     An item can have its own "packing" list instead, and "packingSkip"
     to offer only the first packing choice for an answer, e.g. { "Cut": "Whole (no cutting)" }. */
  packing: ["All in one bag", "1 lb packs", "2 lb packs", "3 lb packs", "5 lb packs", "Other size (write below)"],

  daysAhead: 7,              // how many days ahead customers can choose
  closedDays: ["2027-01-01"], // e.g. ["2026-12-25"] to block a date (Jan 1: New Year's Day)
  /* Early closing on one date: no orders after this time that day, and no
     pickup or delivery windows ending after it. Other days stay normal. */
  earlyClose: { "2026-12-25": "5 PM" },

  categories: [
    {
      id: "chicken",
      name: "Chicken",
      items: [
        {
          id: "whole-chicken",
          name: "Whole Chicken",
          price: 3.49,
          priceUnit: "lb",
          unit: "each",
          countName: ["chicken", "chickens"],
          avgWeight: 3,
          packing: ["1 whole chicken per bag", "½ chicken per bag"],
          packingSkip: { "Cut": "Whole (no cutting)" },
          min: 1, step: 1,
          choices: ["Skin", "Cut", "BBQ cut"],
          combos: [
            { "Skin": ["With skin", "Without skin"], "Cut": ["Whole (no cutting)"], "BBQ cut": ["No"] },
            { "Skin": ["With skin", "Without skin"], "Cut": ["2 pieces", "4 pieces", "6 pieces", "8 pieces"], "BBQ cut": ["Yes", "No"] },
            { "Skin": ["With skin", "Without skin"], "Cut": ["12 pieces", "14 pieces", "16 pieces", "18 pieces", "20 pieces"], "BBQ cut": ["No"] }
          ]
        },
        {
          id: "whole-chicken-hand",
          name: "Whole Chicken (Hand Slaughtered)",
          price: 3.99,
          priceUnit: "lb",
          unit: "each",
          countName: ["chicken", "chickens"],
          avgWeight: 3,
          packing: ["1 whole chicken per bag", "½ chicken per bag"],
          packingSkip: { "Cut": "Whole (no cutting)" },
          min: 1, step: 1,
          choices: ["Skin", "Cut", "BBQ cut"],
          combos: [
            { "Skin": ["With skin", "Without skin"], "Cut": ["Whole (no cutting)"], "BBQ cut": ["No"] },
            { "Skin": ["With skin", "Without skin"], "Cut": ["2 pieces", "4 pieces", "6 pieces", "8 pieces"], "BBQ cut": ["Yes", "No"] },
            { "Skin": ["With skin", "Without skin"], "Cut": ["12 pieces", "14 pieces", "16 pieces", "18 pieces", "20 pieces"], "BBQ cut": ["No"] }
          ]
        },
        {
          id: "rooster",
          name: "Rooster",
          note: "Priced per bird.",
          price: 21.99,
          priceUnit: "each",
          unit: "each",
          countName: ["rooster", "roosters"],
          packing: ["1 whole rooster per bag", "½ rooster per bag"],
          packingSkip: { "Cut": "Whole (no cutting)" },
          min: 1, step: 1,
          choices: ["Skin", "Cut", "BBQ cut"],
          combos: [
            { "Skin": ["With skin", "Without skin"], "Cut": ["Whole (no cutting)"], "BBQ cut": ["No"] },
            { "Skin": ["With skin", "Without skin"], "Cut": ["2 pieces", "4 pieces", "6 pieces", "8 pieces"], "BBQ cut": ["Yes", "No"] },
            { "Skin": ["With skin", "Without skin"], "Cut": ["12 pieces", "14 pieces", "16 pieces", "18 pieces", "20 pieces"], "BBQ cut": ["No"] }
          ]
        },
        {
          id: "leg-quarter",
          name: "Chicken Leg Quarter",
          price: 1.49,
          priceUnit: "lb",
          unit: "lb",
          units: ["lb", "each"],
          countName: ["leg quarter", "leg quarters"],
          min: 1, step: 1,
          choices: ["Skin", "Cut", "BBQ cut"],
          combos: [
            { "Skin": ["With skin", "Without skin"], "Cut": ["Whole", "2 pieces"], "BBQ cut": ["Yes", "No"] },
            { "Skin": ["With skin", "Without skin"], "Cut": ["3 pieces", "4 pieces"], "BBQ cut": ["No"] }
          ]
        },
        {
          id: "chicken-breast",
          name: "Boneless Chicken Breast",
          note: "Skinless. Sold by weight.",
          price: 4.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)", "Small pieces (about 1 in)", "Very small pieces (about ½ in)", "Extra small (about ¼ in, taco cut)", "Ground (thick)", "Ground (fine)", "Ground (very fine)"] }
          ]
        },
        {
          id: "chicken-breast-hand",
          name: "Boneless Chicken Breast (Hand Slaughtered)",
          note: "Skinless. Sold by weight.",
          price: 5.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)", "Small pieces (about 1 in)", "Very small pieces (about ½ in)", "Extra small (about ¼ in, taco cut)", "Ground (thick)", "Ground (fine)", "Ground (very fine)"] }
          ]
        },
        {
          id: "chicken-thigh",
          name: "Boneless Chicken Thigh",
          note: "Skinless. Sold by weight.",
          price: 3.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)", "Small pieces (about 1 in)", "Very small pieces (about ½ in)", "Extra small (about ¼ in, taco cut)", "Ground (thick)", "Ground (fine)", "Ground (very fine)"] }
          ]
        },
        {
          id: "chicken-tenders",
          name: "Chicken Tenders",
          note: "Sold by weight or by piece.",
          price: 4.99,
          priceUnit: "lb",
          unit: "lb",
          units: ["lb", "each"],
          countName: ["tender", "tenders"],
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Small pieces (about 1 in)", "Custom (describe below)"] }
          ]
        },
        {
          id: "drumsticks",
          name: "Chicken Drumsticks",
          note: "Sold by weight. Choose No BBQ cut to get them as is.",
          price: 1.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Skin", "BBQ cut"],
          combos: [
            { "Skin": ["With skin", "Without skin"], "BBQ cut": ["Yes", "No"] }
          ]
        },
        {
          id: "wings",
          name: "Chicken Wings",
          note: "With skin. Sold by weight.",
          price: 3.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Split in two"] }
          ]
        }
      ]
    },
    {
      id: "turkey",
      name: "Turkey",
      note: "Frozen whole halal turkeys, about 12–14 lb each. Order for pickup or delivery by Wed, Nov 25.",
      until: "2026-11-25",
      items: [
        {
          id: "whole-turkey",
          name: "Whole Halal Turkey (Frozen)",
          note: "Comes frozen. Average weight 12–14 lb. Final price by actual weight.",
          price: 2.99,
          priceUnit: "lb",
          unit: "each",
          countName: ["turkey", "turkeys"],
          avgWeight: 13,
          packing: [],          // sold whole and frozen: no packing choice
          until: "2026-11-25",
          min: 1, step: 1
        }
      ]
    },
    {
      id: "lamb",
      name: "Lamb",
      note: "All our lamb is New Zealand grass-fed and comes frozen.",
      items: [
        {
          id: "lamb-leg",
          name: "Lamb Leg",
          note: "Cut on the band saw. Sold by weight.",
          price: 7.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)", "Small pieces (about 1 in)", "Very small pieces (about ½ in)", "Slices (1 in)"] }
          ]
        },
        {
          id: "lamb-shoulder",
          name: "Lamb Shoulder",
          note: "Cut on the band saw. Sold by weight.",
          price: 6.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)", "Small pieces (about 1 in)", "Very small pieces (about ½ in)", "Slices (1 in)", "Slices (½ in)"] }
          ]
        },
        {
          id: "lamb-shank",
          name: "Lamb Shank",
          note: "Cut on the band saw. Sold by weight.",
          price: 6.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Large pieces (each shank cut in 2)", "Medium pieces (each shank cut in 3)", "Small pieces (each shank cut in 4)"] }
          ]
        },
        {
          id: "lamb-feet",
          name: "Lamb Feet",
          note: "Sold by weight.",
          price: 4.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Type", "Cut"],
          combos: [
            { "Type": ["Brown", "White"], "Cut": ["Whole (no cutting)", "2 pieces", "3 pieces", "4 pieces"] }
          ]
        }
      ]
    },
    {
      id: "beef",
      name: "Beef",
      items: [
        {
          id: "beef-boneless",
          name: "Boneless Beef",
          note: "Boneless only. Sold by weight.",
          priceChoice: "Fat",
          prices: { "With fat": 6.99, "Without fat": 7.99 },
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Fat", "Cut"],
          combos: [
            { "Fat": ["With fat", "Without fat"], "Cut": ["Whole (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)", "Small pieces (about 1 in)", "Very small pieces (about ½ in)", "Extra small (about ¼ in, taco cut)", "Ground (thick)", "Ground (fine)", "Ground (very fine)"] }
          ]
        },
        {
          id: "beef-shank-boneless",
          name: "Boneless Beef Shank (for Nihari)",
          note: "Already cleaned. Sold by weight.",
          price: 9.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)"] }
          ]
        },
        {
          id: "beef-feet",
          name: "Beef Feet",
          note: "Priced by weight. Each foot is about 4 lb.",
          price: 3.99,
          priceUnit: "lb",
          unit: "each",
          countName: ["foot", "feet"],
          avgWeight: 4,
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Sliced (about 1½ in)", "Sliced and split in the middle"] }
          ]
        },
        {
          id: "beef-bones",
          name: "Beef Bones",
          note: "Cut on the band saw. Sold by weight.",
          price: 3.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Large pieces", "Medium pieces", "Small pieces"] }
          ]
        }
      ]
    },
    {
      id: "goat",
      name: "Goat",
      note: "Fresh baby goat is available Friday and Saturday only.",
      items: [
        {
          id: "baby-goat-mix",
          name: "Fresh Baby Goat (Mixed)",
          image: "images/hero-goat-chops.jpg",
          note: "Mixed cuts, sold by weight.",
          price: 13.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          days: ["Fri", "Sat"],
          choices: ["Cut"],
          combos: [
            { "Cut": ["As is (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)", "Small pieces (about 1 in)", "Very small pieces (about ½ in)"] }
          ]
        }
      ]
    },
    {
      id: "veal",
      name: "Veal",
      note: "Fresh veal is available Friday and Saturday only.",
      items: [
        {
          id: "veal-bone-in",
          name: "Fresh Veal (Mixed, Bone-in)",
          note: "Mixed bone-in cuts, sold by weight.",
          price: 8.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          days: ["Fri", "Sat"],
          choices: ["Cut"],
          combos: [
            { "Cut": ["As is (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)", "Small pieces (about 1 in)"] }
          ]
        },
        {
          id: "veal-boneless",
          name: "Fresh Veal (Boneless)",
          note: "Sold by weight.",
          price: 10.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          days: ["Fri", "Sat"],
          choices: ["Cut"],
          combos: [
            { "Cut": ["Whole (no cutting)", "Large pieces (about 3 in)", "Medium pieces (about 2 in)", "Small pieces (about 1 in)"] }
          ]
        },
        {
          id: "veal-ground",
          name: "Fresh Ground Veal",
          note: "Sold by weight.",
          price: 10.99,
          priceUnit: "lb",
          unit: "lb",
          min: 1, step: 1,
          days: ["Fri", "Sat"],
          choices: ["Cut"],
          combos: [
            { "Cut": ["Ground (thick)", "Ground (fine)", "Ground (very fine)"] }
          ]
        }
      ]
    }
  ]
};

/* Sold out: an item with hidden: true is not shown (set from the staff page Menu tab).
   Seasonal items: a category or item with until: "YYYY-MM-DD" is shown through
   that date (store time) and can only be picked up or delivered by then. After
   it, it disappears from the website by itself. */
(function () {
  var M = window.MEAT_MENU;
  var today;
  try { today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date()); }
  catch (e) { var d = new Date(); today = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  // The staff page Menu tab edits the full list, including sold-out and ended items
  try { window.MEAT_MENU_ALL = JSON.parse(JSON.stringify(M.categories)); } catch (e) { window.MEAT_MENU_ALL = null; }
  // Hidden (sold out) items and ended seasonal items are not shown to customers
  var live = function (x) { return !x.hidden && (!x.until || today <= x.until); };
  M.categories = M.categories.filter(live).map(function (c) { c.items = (c.items || []).filter(live); return c; })
    .filter(function (c) { return c.items.length; });
})();
