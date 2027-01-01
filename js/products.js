/* ==========================================================================
   SNGK. — Issue 01 Flagship Archive
   Store Config, Taxonomy, Shipping Zones, FAQs & Product Catalog
   ========================================================================== */

window.SNGK_DEFAULT_SHIPPING_ZONES = [
  { id: 'jatim', label: 'Jawa Timur (Gresik, SBY, Malang)', cost: 10000, eta: '1–2 hari' },
  { id: 'jawa-bali', label: 'Jawa Tengah, Jabar, Jabodetabek, Bali', cost: 18000, eta: '2–4 hari' },
  { id: 'luar-jawa', label: 'Luar Jawa (Sumatera, Kalimantan, dll.)', cost: 35000, eta: '4–7 hari' }
];

window.SNGK_DEFAULT_FAQS = [
  {
    q: 'Pengiriman & Ekspedisi',
    a: 'Dikirim dari Gresik, Jawa Timur setiap Senin–Sabtu menggunakan J&T / JNE. Estimasi 1–3 hari kerja Pulau Jawa. Gratis ongkir untuk belanja di atas Rp 500.000.'
  },
  {
    q: 'Ukuran & Tukar Size',
    a: 'Tukar ukuran tersedia maksimal 2x24 jam setelah barang diterima selama stok masih ada, hangtag utuh, belum dicuci, dan disertai video unboxing.'
  },
  {
    q: 'Panduan Perawatan',
    a: 'Cuci dengan air dingin secara terbalik, hindari pemutih, jangan menyetrika langsung di atas area sablon plastisol discharge.'
  }
];

window.SNGK_AURA_PRESETS = [
  { name: 'Champagne', glow: '#E5DCC5', glowAlt: '#C4E4FF' },
  { name: 'Glacial Ice', glow: '#8BC9FF', glowAlt: '#DCEFFF' },
  { name: 'Bone Gold', glow: '#E5C99A', glowAlt: '#F5EFE0' },
  { name: 'Crimson Ruby', glow: '#C43E47', glowAlt: '#E68A90' },
  { name: 'Amethyst', glow: '#9F84DE', glowAlt: '#CBBDF2' },
  { name: 'Steel Mist', glow: '#78B2C2', glowAlt: '#B6DCE6' },
  { name: 'Obsidian Silver', glow: '#D4D4D8', glowAlt: '#71717A' }
];

window.SNGK_STORE_CONFIG = {
  brandName: 'SNGK.',
  handle: 'sngk.official',
  issueLabel: 'ISSUE 01 — HEAVYWEIGHT ARCHIVE // GRESIK, ID',
  origin: 'Gresik, Jawa Timur',
  coordinates: "7°10'S 112°39'E",
  whatsappNumber: '62881026084980',
  whatsappLabel: 'Admin 1',
  whatsappNumberSecondary: '6283117100094',
  whatsappLabelSecondary: 'Admin 2',
  instagramUrl: 'https://instagram.com/sngk.official',
  tiktokUrl: 'https://tiktok.com/@sngk.official',
  freeShippingThreshold: 500000,
  musicUrl: 'assets/bg-music.mp3', // Simpan file MP3 di folder assets/bg-music.mp3
  marqueeText: 'SNGK.OFFICIAL // ISSUE 01 — KATUN TEBAL 240GSM // EDISI TERBATAS // TANPA RESTOCK',
  shippingNote: 'Dikirim dari Gresik, Jawa Timur (J&T / JNE). Estimasi 1–3 hari kerja Pulau Jawa.',
  dropStatus: 'LIVE', // 'LIVE' | 'SOON' | 'CLOSED'
  dropMessage: '',
  bankName: 'BCA',
  bankAccountNo: '', // Isi di Admin Studio -> Settings -> Pembayaran
  bankAccountHolder: 'SNGK. Official',
  qrisImageUrl: '', // Upload gambar QRIS di Admin Studio -> Settings -> Pembayaran
  useUniqueCode: true,
  paymentDeadlineHours: 24,
  paymentNote: 'Transfer sesuai nominal hingga 3 digit terakhir agar verifikasi mutasi cepat & akurat.',
  shippingZones: window.SNGK_DEFAULT_SHIPPING_ZONES,
  faqs: window.SNGK_DEFAULT_FAQS
};

window.SNGK_TAXONOMY = [
  { id: 'ALL', label: 'SEMUA', description: 'Semua koleksi arsip yang dirilis.' },
  {
    id: 'TOPS',
    label: 'ATASAN',
    description: 'Kaos heavyweight, boxy tee, dan lengan panjang 240GSM.',
    subCategories: [
      { id: 'ALL', label: 'SEMUA ATASAN' },
      { id: 'HEAVY TEES', label: 'KAOS TEBAL' },
      { id: 'LONG SLEEVE', label: 'LENGAN PANJANG' },
      { id: 'BOXY FIT', label: 'BOXY FIT' }
    ]
  },
  {
    id: 'OUTERWEAR',
    label: 'JAKET & LUARAN',
    description: 'Hoodie heavyweight, crewneck, dan jaket edisi arsip.',
    soonNote: 'Koleksi Hoodie & Outerwear sedang dalam tahap pengembangan produksi.',
    subCategories: [
      { id: 'ALL', label: 'SEMUA LUARAN' },
      { id: 'HOODIE', label: 'HOODIE' },
      { id: 'CREWNECK', label: 'CREWNECK' },
      { id: 'JACKET', label: 'JAKET' }
    ]
  },
  {
    id: 'HEADWEAR',
    label: 'TOPI',
    description: 'Topi cap, 5-panel, dad hat, dan kupluk rajut.',
    soonNote: 'Rilisan perdana Topi & Kupluk SNGK. dijadwalkan pada drop berikutnya.',
    subCategories: [
      { id: 'ALL', label: 'SEMUA TOPI' },
      { id: 'CAP', label: 'TOPI' },
      { id: 'BEANIE', label: 'KUPLUK' }
    ]
  },
  {
    id: 'BAGS',
    label: 'TAS',
    description: 'Tote bag kanvas tebal & tas selempang.',
    soonNote: 'Koleksi Tote Bag & Tas Selempang kanvas 16oz sedang disiapkan untuk rilisan mendatang.',
    subCategories: [
      { id: 'ALL', label: 'SEMUA TAS' },
      { id: 'TOTE', label: 'TOTE BAG' },
      { id: 'SLING', label: 'TAS SELEMPANG' }
    ]
  },
  {
    id: 'ACCESSORIES',
    label: 'AKSESORIS',
    description: 'Enamel pin, gantungan kunci, patch, dan aksesoris arsip lainnya.',
    soonNote: 'Aksesoris kecil (Pin Enamel, Gantungan Kunci, Stiker Pack) segera menyusul.',
    subCategories: [
      { id: 'ALL', label: 'SEMUA AKSESORIS' },
      { id: 'PINS', label: 'PIN ENAMEL' },
      { id: 'KEYCHAIN', label: 'GANTUNGAN KUNCI' },
      { id: 'OTHER', label: 'LAINNYA' }
    ]
  }
];

window.SNGK_SIZE_CHART = {
  tee: [
    { size: 'S', width: '52 cm', length: '68 cm', sleeve: '22 cm' },
    { size: 'M', width: '55 cm', length: '71 cm', sleeve: '23 cm' },
    { size: 'L', width: '58 cm', length: '74 cm', sleeve: '24 cm' },
    { size: 'XL', width: '61 cm', length: '77 cm', sleeve: '25 cm' },
    { size: 'XXL', width: '64 cm', length: '79 cm', sleeve: '26 cm' }
  ],
  ls: [
    { size: 'S', width: '52 cm', length: '69 cm', sleeve: '60 cm' },
    { size: 'M', width: '55 cm', length: '72 cm', sleeve: '62 cm' },
    { size: 'L', width: '58 cm', length: '75 cm', sleeve: '64 cm' },
    { size: 'XL', width: '61 cm', length: '78 cm', sleeve: '66 cm' },
    { size: 'XXL', width: '64 cm', length: '80 cm', sleeve: '68 cm' }
  ],
  oneSize: [
    { size: 'ALL SIZE', width: 'Adjustable', length: 'Standard Fit', sleeve: '—' }
  ]
};

window.SNGK_PRODUCTS = [
  {
    id: 1,
    sku: 'SGK-01',
    name: 'Ram Skull Archive LS',
    department: 'TOPS',
    subCategory: 'LONG SLEEVE',
    category: 'LONG SLEEVE',
    tags: ['LONG SLEEVE'],
    price: 195000,
    hpp: 110000,
    stock: 7,
    sizeStock: { S: 1, M: 2, L: 2, XL: 1, XXL: 1 },
    status: 'READY',
    featured: true,
    colorway: 'Jet Black',
    glow: '#E5DCC5',
    glowAlt: '#C4E4FF',
    isCutout: false,
    gsm: '240 GSM Combed Cotton',
    print: 'Plastisol Discharge + Sleeve Thorn Print',
    fit: 'Relaxed Boxy Long Sleeve',
    photoView: 'FRONT VIEW',
    defaultSide: 'FRONT',
    image: 'assets/ls-ram-skull.jpg',
    imageFront: 'assets/ls-ram-skull.jpg',
    imageBack: 'assets/ls-ram-skull-back.jpg',
    imageFocus: 'center 28%',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    sizeChartType: 'ls',
    desc: 'Siluet lengan panjang hitam pekat berbahan 240GSM heavyweight combed cotton dengan ilustrasi tengkorak domba mekanis, tipografi metal SNGK, dan ornamen duri di kedua lengan.'
  },
  {
    id: 2,
    sku: 'SGK-02',
    name: 'Mark Your Era LS',
    department: 'TOPS',
    subCategory: 'LONG SLEEVE',
    category: 'LONG SLEEVE',
    tags: ['LONG SLEEVE'],
    price: 195000,
    hpp: 110000,
    stock: 3,
    sizeStock: { S: 0, M: 1, L: 1, XL: 1, XXL: 0 },
    status: 'LOW',
    featured: true,
    colorway: 'Washed Charcoal',
    glow: '#8BC9FF',
    glowAlt: '#DCEFFF',
    isCutout: false,
    gsm: '240 GSM Washed Cotton',
    print: 'Halftone Photo Print + Brush Sleeve Accents',
    fit: 'Relaxed Boxy Long Sleeve',
    photoView: 'FRONT VIEW',
    defaultSide: 'FRONT',
    image: 'assets/ls-mark-your-era.jpg',
    imageFront: 'assets/ls-mark-your-era.jpg',
    imageBack: 'assets/ls-mark-your-era-back.jpg',
    imageFocus: 'center 30%',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    sizeChartType: 'ls',
    desc: 'Terinspirasi dari arsip panggung bawah tanah. Foto halftone monokrom "MARK YOUR ERA" di atas katun washed charcoal dengan logo SNGK bergaya distressed dan aksen lengan tajam.'
  },
  {
    id: 3,
    sku: 'SGK-03',
    name: 'Grid Monogram Boxy Tee',
    department: 'TOPS',
    subCategory: 'HEAVY TEES',
    category: 'BOXY FIT',
    tags: ['HEAVY TEES', 'BOXY FIT'],
    price: 165000,
    hpp: 90000,
    stock: 8,
    sizeStock: { S: 1, M: 2, L: 3, XL: 1, XXL: 1 },
    status: 'READY',
    featured: false,
    colorway: 'Washed Charcoal',
    glow: '#E5C99A',
    glowAlt: '#F5EFE0',
    isCutout: false,
    gsm: '240 GSM Washed Heavy Cotton',
    print: 'Soft-Hand Cream Discharge Back Print',
    fit: 'Boxy Drop-Shoulder',
    photoView: 'BACK VIEW',
    defaultSide: 'BACK',
    image: 'assets/boxy-grid-monogram.jpg',
    imageFront: '',
    imageBack: 'assets/boxy-grid-monogram.jpg',
    imageFocus: 'center 34%',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    sizeChartType: 'tee',
    desc: 'Kaos boxy-fit berwarna washed charcoal dengan sablon punggung monogram serif "SN / GK" berwarna krem, lengkap dengan garis grid arsitektural dan crop marks presisi.'
  },
  {
    id: 4,
    sku: 'SGK-04',
    name: 'Slate Serif Boxy Tee',
    department: 'TOPS',
    subCategory: 'HEAVY TEES',
    category: 'HEAVY TEES',
    tags: ['HEAVY TEES', 'BOXY FIT'],
    price: 165000,
    hpp: 90000,
    stock: 6,
    sizeStock: { S: 1, M: 1, L: 2, XL: 2, XXL: 0 },
    status: 'READY',
    featured: false,
    colorway: 'Washed Slate Grey',
    glow: '#C43E47',
    glowAlt: '#E68A90',
    isCutout: false,
    gsm: '240 GSM Washed Heavy Cotton',
    print: 'Matte Black Stencil Serif + Crimson Square Mark',
    fit: 'Boxy Drop-Shoulder',
    photoView: 'BACK VIEW',
    defaultSide: 'BACK',
    image: 'assets/boxy-slate-underline.jpg',
    imageFront: '',
    imageBack: 'assets/boxy-slate-underline.jpg',
    imageFocus: 'center 32%',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    sizeChartType: 'tee',
    desc: 'Warna washed slate grey yang tenang dan kontras tajam. Menampilkan grafis tipografi serif "SNGK" terpotong garis horizontal dengan tanda titik merah ikonik di bagian belakang.'
  },
  {
    id: 5,
    sku: 'SGK-05',
    name: 'Raven & Skull LS',
    department: 'TOPS',
    subCategory: 'LONG SLEEVE',
    category: 'LONG SLEEVE',
    tags: ['LONG SLEEVE'],
    price: 195000,
    hpp: 110000,
    stock: 4,
    sizeStock: { S: 0, M: 1, L: 2, XL: 1, XXL: 0 },
    status: 'LOW',
    featured: true,
    colorway: 'Washed Charcoal',
    glow: '#9F84DE',
    glowAlt: '#CBBDF2',
    isCutout: false,
    gsm: '240 GSM Washed Cotton',
    print: 'High-Detail White Discharge Ink',
    fit: 'Relaxed Boxy Long Sleeve',
    photoView: 'FRONT VIEW',
    defaultSide: 'FRONT',
    image: 'assets/ls-raven-skull.jpg',
    imageFront: 'assets/ls-raven-skull.jpg',
    imageBack: 'assets/ls-raven-skull-back.jpg',
    imageFocus: 'center 30%',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    sizeChartType: 'ls',
    desc: 'Lengan panjang washed charcoal dengan ilustrasi gagak di atas tengkorak yang dililit kawat berduri. Dipadukan wordmark SNGK bergerigi dan rib cuff tebal anti melar.'
  },
  {
    id: 6,
    sku: 'SGK-06',
    name: 'Reaper Chord LS',
    department: 'TOPS',
    subCategory: 'LONG SLEEVE',
    category: 'LONG SLEEVE',
    tags: ['LONG SLEEVE'],
    price: 195000,
    hpp: 110000,
    stock: 5,
    sizeStock: { S: 1, M: 1, L: 2, XL: 1, XXL: 0 },
    status: 'READY',
    featured: false,
    colorway: 'Washed Charcoal',
    glow: '#78B2C2',
    glowAlt: '#B6DCE6',
    isCutout: false,
    gsm: '240 GSM Washed Cotton',
    print: 'High-Detail White Discharge Ink',
    fit: 'Relaxed Boxy Long Sleeve',
    photoView: 'FRONT VIEW',
    defaultSide: 'FRONT',
    image: 'assets/ls-guitar-reaper.jpg',
    imageFront: 'assets/ls-guitar-reaper.jpg',
    imageBack: '',
    imageFocus: 'center 30%',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    sizeChartType: 'ls',
    desc: 'Artikel grafis edisi terbatas bergaya retro metal. Ilustrasi grim reaper memainkan gitar elektrik dengan bilah sabit di atas katun washed charcoal 240GSM.'
  }
];
