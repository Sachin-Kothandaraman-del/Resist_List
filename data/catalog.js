// The "store". Nothing here is real — these are temptations you get to resist.
// Every product uses an emoji as its image, so the whole app is self-contained
// and runs offline with zero binary assets.

export const CATEGORIES = [
  { id: 'food', label: 'Food & Drinks', emoji: '🍕' },
  { id: 'fashion', label: 'Fashion', emoji: '👟' },
  { id: 'tech', label: 'Tech & Gadgets', emoji: '🎧' },
  { id: 'impulse', label: 'Impulse Buys', emoji: '✨' },
];

export const CATALOG = [
  // ---- Food & Drinks ----
  { id: 'midnight-pizza', name: 'Midnight Pizza', emoji: '🍕', price: 18.99, category: 'food', tagline: "You're not hungry, you're bored." },
  { id: 'bubble-tea', name: 'Bubble Tea XL', emoji: '🧋', price: 6.5, category: 'food', tagline: 'Sugar in a cup, $6 out the door.' },
  { id: 'truffle-burger', name: 'Truffle Burger', emoji: '🍔', price: 22.0, category: 'food', tagline: 'It is still just a burger.' },
  { id: 'dozen-donuts', name: 'Dozen Donuts', emoji: '🍩', price: 14.99, category: 'food', tagline: 'You will eat two and feel sad.' },
  { id: 'sushi-platter', name: 'Sushi Platter', emoji: '🍣', price: 32.0, category: 'food', tagline: 'Future-you wanted that $32.' },
  { id: 'iced-coffee', name: 'Caramel Iced Coffee', emoji: '☕', price: 5.75, category: 'food', tagline: 'The daily $6 that becomes $2,000 a year.' },
  { id: 'spicy-ramen', name: 'Spicy Ramen Bowl', emoji: '🍜', price: 15.5, category: 'food', tagline: 'You have ramen at home.' },
  { id: 'ice-cream', name: 'Pint of Ice Cream', emoji: '🍦', price: 7.99, category: 'food', tagline: 'A 9pm decision you will regret.' },

  // ---- Fashion ----
  { id: 'hype-sneakers', name: 'Hype Sneakers', emoji: '👟', price: 129.99, category: 'fashion', tagline: 'You own seven pairs already.' },
  { id: 'designer-hoodie', name: 'Designer Hoodie', emoji: '🧥', price: 89.0, category: 'fashion', tagline: '$89 for a logo.' },
  { id: 'sunglasses', name: 'Designer Sunglasses', emoji: '🕶️', price: 45.0, category: 'fashion', tagline: 'You sit on them within a week.' },
  { id: 'minimalist-watch', name: 'Minimalist Watch', emoji: '⌚', price: 199.0, category: 'fashion', tagline: 'Your phone tells time for free.' },
  { id: 'leather-handbag', name: 'Leather Handbag', emoji: '👜', price: 249.0, category: 'fashion', tagline: 'A quarter of a grand.' },
  { id: 'graphic-tee', name: 'Limited Graphic Tee', emoji: '👕', price: 34.99, category: 'fashion', tagline: 'Limited, like your patience.' },

  // ---- Tech & Gadgets ----
  { id: 'wireless-earbuds', name: 'Wireless Earbuds', emoji: '🎧', price: 159.0, category: 'tech', tagline: 'Your current ones work fine.' },
  { id: 'mech-keyboard', name: 'Mechanical Keyboard', emoji: '⌨️', price: 119.0, category: 'tech', tagline: 'The clack will not make you faster.' },
  { id: 'phone-case', name: 'Designer Phone Case', emoji: '📱', price: 24.99, category: 'tech', tagline: 'Case number five.' },
  { id: 'mini-drone', name: 'Mini Drone', emoji: '🛸', price: 299.0, category: 'tech', tagline: 'Flown twice, then a drawer forever.' },
  { id: 'smart-speaker', name: 'Smart Speaker', emoji: '🔊', price: 99.0, category: 'tech', tagline: 'To ask it the weather.' },
  { id: 'power-bank', name: 'Giant Power Bank', emoji: '🔋', price: 39.99, category: 'tech', tagline: 'You have three in a drawer.' },
  { id: 'instant-camera', name: 'Instant Camera', emoji: '📷', price: 89.0, category: 'tech', tagline: 'The film costs more than the camera.' },

  // ---- Impulse Buys ----
  { id: 'succulent', name: 'Cute Succulent', emoji: '🪴', price: 12.99, category: 'impulse', tagline: 'It will not survive the month.' },
  { id: 'scented-candle', name: 'Scented Candle', emoji: '🕯️', price: 19.99, category: 'impulse', tagline: '"Warm Vanilla Regret".' },
  { id: 'desk-gadget', name: 'Desk Fidget Gadget', emoji: '🧩', price: 16.5, category: 'impulse', tagline: 'Distraction, $16.50.' },
  { id: 'aesthetic-mug', name: 'Aesthetic Mug', emoji: '🫖', price: 13.99, category: 'impulse', tagline: 'Mug number twelve.' },
  { id: 'figurine', name: 'Collectible Figurine', emoji: '🧸', price: 29.99, category: 'impulse', tagline: 'It stays in the box, right?' },
  { id: 'lottery-tickets', name: 'Lottery Tickets', emoji: '🎟️', price: 10.0, category: 'impulse', tagline: 'The house always wins.' },
  { id: 'band-merch', name: 'Band Merch', emoji: '🎸', price: 39.99, category: 'impulse', tagline: 'A tour shirt for a tour you missed.' },
];

export const ITEMS_BY_ID = Object.fromEntries(CATALOG.map((p) => [p.id, p]));
