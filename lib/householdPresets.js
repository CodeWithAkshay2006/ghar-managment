/**
 * Single source of truth for everyday Indian household items with
 * English, Hinglish, and Hindi (Devanagari) names and aliases across all 8 categories.
 */
export const HOUSEHOLD_PRESETS = [
  // Kitchen and Groceries
  { name: 'Atta (Wheat Flour)', hi: 'आटा', category: 'Kitchen and Groceries', unit: 'kg', min: 2, aliases: 'atta, aata, wheat flour, gehu atta, आटा' },
  { name: 'Basmati Rice', hi: 'चावल', category: 'Kitchen and Groceries', unit: 'kg', min: 2, aliases: 'rice, chawal, basmati, चावल' },
  { name: 'Toor Dal', hi: 'अरहर दाल', category: 'Kitchen and Groceries', unit: 'kg', min: 1, aliases: 'dal, daal, toor dal, arhar dal, दाल, अरहर' },
  { name: 'Moong Dal', hi: 'मूंग दाल', category: 'Kitchen and Groceries', unit: 'kg', min: 1, aliases: 'moong dal, mung dal, मूंग दाल' },
  { name: 'Sugar', hi: 'चीनी', category: 'Kitchen and Groceries', unit: 'kg', min: 1, aliases: 'sugar, cheeni, chini, shakkar, चीनी' },
  { name: 'Salt', hi: 'नमक', category: 'Kitchen and Groceries', unit: 'packet', min: 1, aliases: 'salt, namak, tata salt, नमक' },
  { name: 'Mustard Oil', hi: 'सरसों तेल', category: 'Kitchen and Groceries', unit: 'bottle', min: 1, aliases: 'mustard oil, sarson tel, tel, oil, सरसों तेल' },
  { name: 'Refined Cooking Oil', hi: 'रिफाइंड तेल', category: 'Kitchen and Groceries', unit: 'litre', min: 1, aliases: 'cooking oil, refined oil, tel, oil, तेल' },
  { name: 'Desi Ghee', hi: 'देसी घी', category: 'Kitchen and Groceries', unit: 'jar', unitOverride: 'box', min: 1, aliases: 'ghee, desi ghee, घी' },
  { name: 'Tea Leaves (Chai Patti)', hi: 'चाय पत्ती', category: 'Kitchen and Groceries', unit: 'packet', min: 1, aliases: 'tea, tea leaves, chai, chay, chai patti, चाय' },
  { name: 'Coffee', hi: 'कॉफी', category: 'Kitchen and Groceries', unit: 'bottle', min: 1, aliases: 'coffee, nescafe, bru, कॉफी' },
  { name: 'Besan (Gram Flour)', hi: 'बेसन', category: 'Kitchen and Groceries', unit: 'kg', min: 1, aliases: 'besan, gram flour, बेसन' },
  { name: 'Suji (Rava)', hi: 'सूजी', category: 'Kitchen and Groceries', unit: 'kg', min: 1, aliases: 'suji, sooji, rava, semolina, सूजी' },
  { name: 'Poha', hi: 'पोहा', category: 'Kitchen and Groceries', unit: 'kg', min: 1, aliases: 'poha, chivda, flattened rice, पोहा' },
  { name: 'Haldi (Turmeric)', hi: 'हल्दी', category: 'Kitchen and Groceries', unit: 'packet', min: 1, aliases: 'haldi, turmeric, हल्दी' },
  { name: 'Mirchi Powder', hi: 'लाल मिर्च', category: 'Kitchen and Groceries', unit: 'packet', min: 1, aliases: 'mirch, mirchi, red chilli, लाल मिर्च' },
  { name: 'Jeera (Cumin)', hi: 'जीरा', category: 'Kitchen and Groceries', unit: 'packet', min: 1, aliases: 'jeera, jira, cumin, जीरा' },

  // Snacks and Beverages
  { name: 'Parle-G Biscuits', hi: 'पार्ले-जी बिस्कुट', category: 'Snacks and Beverages', unit: 'packet', min: 2, aliases: 'parle g, parle-g, biscuit, biscuits, पार्ले-जी, बिस्कुट' },
  { name: 'Good Day Biscuits', hi: 'गुड डे बिस्कुट', category: 'Snacks and Beverages', unit: 'packet', min: 2, aliases: 'good day, biscuit, biscuits, बिस्कुट' },
  { name: 'Namkeen (Bhujia)', hi: 'नमकीन', category: 'Snacks and Beverages', unit: 'packet', min: 2, aliases: 'namkeen, bhujia, mixture, sev, नमकीन' },
  { name: 'Maggi Noodles', hi: 'मैगी', category: 'Snacks and Beverages', unit: 'packet', min: 2, aliases: 'maggi, noodles, मैगी' },
  { name: 'Chips', hi: 'चिप्स', category: 'Snacks and Beverages', unit: 'packet', min: 2, aliases: 'chips, lays, wafers, चिप्स' },
  { name: 'Juice', hi: 'जूस', category: 'Snacks and Beverages', unit: 'pack', min: 1, aliases: 'juice, fruit juice, real juice, जूस' },

  // Dairy and Fridge
  { name: 'Milk (Doodh)', hi: 'दूध', category: 'Dairy and Fridge', unit: 'packet', min: 2, aliases: 'milk, doodh, dudh, amul milk, taaza, दूध' },
  { name: 'Curd (Dahi)', hi: 'दही', category: 'Dairy and Fridge', unit: 'pack', min: 1, aliases: 'curd, dahi, yogurt, दही' },
  { name: 'Paneer', hi: 'पनीर', category: 'Dairy and Fridge', unit: 'packet', min: 1, aliases: 'paneer, cottage cheese, पनीर' },
  { name: 'Butter (Makkhan)', hi: 'मक्खन', category: 'Dairy and Fridge', unit: 'pack', min: 1, aliases: 'butter, amul butter, makkhan, मक्खन' },
  { name: 'Eggs (Ande)', hi: 'अंडे', category: 'Dairy and Fridge', unit: 'piece', min: 6, aliases: 'egg, eggs, anda, ande, अंडे' },
  { name: 'Bread', hi: 'ब्रेड', category: 'Dairy and Fridge', unit: 'packet', min: 1, aliases: 'bread, pav, brown bread, ब्रेड' },

  // Fruits and Vegetables
  { name: 'Potato (Aloo)', hi: 'आलू', category: 'Fruits and Vegetables', unit: 'kg', min: 1, aliases: 'potato, potatoes, aloo, alu, आलू' },
  { name: 'Onion (Pyaz)', hi: 'प्याज', category: 'Fruits and Vegetables', unit: 'kg', min: 1, aliases: 'onion, onions, pyaz, pyaaz, kanda, प्याज' },
  { name: 'Tomato (Tamatar)', hi: 'टमाटर', category: 'Fruits and Vegetables', unit: 'kg', min: 1, aliases: 'tomato, tomatoes, tamatar, टमाटर' },
  { name: 'Ginger (Adrak)', hi: 'अदरक', category: 'Fruits and Vegetables', unit: 'g', min: 100, aliases: 'ginger, adrak, अदरक' },
  { name: 'Garlic (Lehsun)', hi: 'लहसुन', category: 'Fruits and Vegetables', unit: 'g', min: 100, aliases: 'garlic, lehsun, lahsun, लहसुन' },
  { name: 'Lemon (Nimbu)', hi: 'नींबू', category: 'Fruits and Vegetables', unit: 'piece', min: 4, aliases: 'lemon, nimbu, नींबू' },
  { name: 'Banana (Kela)', hi: 'केला', category: 'Fruits and Vegetables', unit: 'dozen', min: 1, aliases: 'banana, kela, kele, केला' },
  { name: 'Apple (Seb)', hi: 'सेब', category: 'Fruits and Vegetables', unit: 'kg', min: 1, aliases: 'apple, seb, सेब' },

  // Cleaning
  { name: 'Surf Excel (Detergent)', hi: 'सर्फ', category: 'Cleaning', unit: 'packet', min: 1, aliases: 'surf, surf excel, detergent, washing powder, सर्फ' },
  { name: 'Vim Bar', hi: 'विम बार', category: 'Cleaning', unit: 'piece', min: 1, aliases: 'vim, vim bar, dishwash, bartan soap, विम' },
  { name: 'Dishwash Liquid', hi: 'बर्तन लिक्विड', category: 'Cleaning', unit: 'bottle', min: 1, aliases: 'dishwash liquid, vim liquid, bartan liquid, बर्तन' },
  { name: 'Toilet Cleaner (Harpic)', hi: 'टॉयलेट क्लीनर', category: 'Cleaning', unit: 'bottle', min: 1, aliases: 'harpic, toilet cleaner, टॉयलेट क्लीनर' },
  { name: 'Floor Cleaner (Phenyl)', hi: 'फिनाइल', category: 'Cleaning', unit: 'bottle', min: 1, aliases: 'phenyl, lizol, floor cleaner, फिनाइल' },
  { name: 'Garbage Bags', hi: 'कचरा बैग', category: 'Cleaning', unit: 'pack', min: 1, aliases: 'garbage bag, dustbin bag, kachra bag, कचरा बैग' },

  // Personal Care
  { name: 'Bath Soap (Sabun)', hi: 'साबुन', category: 'Personal Care', unit: 'piece', min: 2, aliases: 'soap, sabun, bath soap, dettol soap, साबुन' },
  { name: 'Shampoo', hi: 'शैम्पू', category: 'Personal Care', unit: 'bottle', min: 1, aliases: 'shampoo, hair wash, शैम्पू' },
  { name: 'Toothpaste', hi: 'टूथपेस्ट', category: 'Personal Care', unit: 'pack', min: 1, aliases: 'toothpaste, colgate, pepsodent, paste, टूथपेस्ट' },
  { name: 'Hair Oil', hi: 'बालों का तेल', category: 'Personal Care', unit: 'bottle', min: 1, aliases: 'hair oil, coconut oil, parachute, तेल' },
  { name: 'Handwash', hi: 'हैंडवॉश', category: 'Personal Care', unit: 'bottle', min: 1, aliases: 'handwash, hand wash, dettol, हैंडवॉश' },
  { name: 'Tissue Paper', hi: 'टिशू पेपर', category: 'Personal Care', unit: 'box', min: 1, aliases: 'tissue, napkin, tissue paper, टिशू' },

  // Medicine and First Aid
  { name: 'Paracetamol (Crocin)', hi: 'पैरासिटामोल', category: 'Medicine and First Aid', unit: 'pack', min: 1, aliases: 'crocin, paracetamol, dolo, fever tablet, dawai, दवाई' },
  { name: 'Antiseptic Liquid (Dettol)', hi: 'डेटॉल', category: 'Medicine and First Aid', unit: 'bottle', min: 1, aliases: 'dettol, savlon, antiseptic, डेटॉल' },
  { name: 'Band-Aid', hi: 'पट्टी', category: 'Medicine and First Aid', unit: 'box', min: 1, aliases: 'bandaid, band-aid, bandage, patti, पट्टी' },
  { name: 'ORS Packet', hi: 'ओआरएस', category: 'Medicine and First Aid', unit: 'packet', min: 2, aliases: 'ors, electral, ओआरएस' },

  // Utilities and Pooja
  { name: 'Agarbatti (Incense)', hi: 'अगरबत्ती', category: 'Utilities and Pooja', unit: 'packet', min: 1, aliases: 'agarbatti, incense, pooja, अगरबत्ती' },
  { name: 'Kapoor (Camphor)', hi: 'कपूर', category: 'Utilities and Pooja', unit: 'box', min: 1, aliases: 'kapoor, camphor, karpur, कपूर' },
  { name: 'Matchbox (Machis)', hi: 'माचिस', category: 'Utilities and Pooja', unit: 'pack', min: 1, aliases: 'matchbox, machis, maachis, माचिस' },
  { name: 'AA Batteries', hi: 'बैटरी', category: 'Utilities and Pooja', unit: 'pack', min: 1, aliases: 'battery, batteries, cell, aa cell, बैटरी' },
  { name: 'LPG Gas Cylinder', hi: 'गैस सिलेंडर', category: 'Utilities and Pooja', unit: 'piece', min: 1, aliases: 'gas, cylinder, lpg, gas cylinder, गैस' }
].map((p) => ({
  name: p.name,
  hi: p.hi,
  category: p.category,
  unit: p.unitOverride || p.unit,
  minimum_stock: p.min,
  aliases: p.aliases
}));
