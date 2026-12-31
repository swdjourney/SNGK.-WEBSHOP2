/* ==========================================================================
   SNGK. — Issue 01 Flagship Archive
   Store Config, Scalable Category Taxonomy & Product Catalog
   ========================================================================== */

window.SNGK_STORE_CONFIG = {
  brandName: 'SNGK.',
  handle: 'sngk.official',
  issueLabel: 'ISSUE 01 — HEAVYWEIGHT ARCHIVE // GRESIK, ID',
  origin: 'Gresik, Jawa Timur',
  coordinates: "7°10'S 112°39'E",
  whatsappNumber: '62881026084980', // WhatsApp Admin 1 (format 62...)
  whatsappLabel: 'Admin 1',
  whatsappNumberSecondary: '6283117100094', // WhatsApp Admin 2 (format 62...)
  whatsappLabelSecondary: 'Admin 2',
  instagramUrl: 'https://instagram.com/sngk.official',
  tiktokUrl: 'https://tiktok.com/@sngk.official',
  freeShippingThreshold: 500000,
  shippingNote: 'Dikirim dari Gresik, Jawa Timur (J&T / JNE). Estimasi 1–3 hari kerja Pulau Jawa.'
};

/**
 * Taksonomi Kategori Utama (Department) -> Sub-Kategori / Fit
 * Cukup tambahkan produk baru di SNGK_PRODUCTS dengan `department` & `subCategory`
 * yang sesuai — angka jumlah produk & chip sub-kategori otomatis menyesuaikan.
 */
window.SNGK_TAXONOMY = [
  {
    id: 'ALL',
    label: 'ALL',
    description: 'Semua koleksi arsip yang dirilis.'
  },
  {
    id: 'TOPS',
    label: 'TOPS',
    description: 'Kaos heavyweight, boxy tee, dan lengan panjang 240GSM.',
    subCategories: [
      { id: 'ALL', label: 'ALL TOPS' },
      { id: 'HEAVY TEES', label: 'HEAVY TEES' },
      { id: 'LONG SLEEVE', label: 'LONG SLEEVE' },
      { id: 'BOXY FIT', label: 'BOXY FIT' }
    ]
  },
  {
    id: 'OUTERWEAR',
    label: 'OUTERWEAR',
    description: 'Hoodie heavyweight, crewneck, dan jaket edisi arsip.',
    soonNote: 'Koleksi Hoodie & Outerwear sedang dalam tahap pengembangan produksi.',
    subCategories: [
      { id: 'ALL', label: 'ALL OUTERWEAR' },
      { id: 'HOODIE', label: 'HOODIE' },
      { id: 'CREWNECK', label: 'CREWNECK' },
      { id: 'JACKET', label: 'JACKET' }
    ]
  },
  {
    id: 'HEADWEAR',
    label: 'HEADWEAR',
    description: 'Topi cap, 5-panel, dad hat, dan ribbed knit beanie.',
    soonNote: 'Rilisan perdana Headwear (Topi & Beanie SNGK.) dijadwalkan pada drop berikutnya.',
    subCategories: [
      { id: 'ALL', label: 'ALL HEADWEAR' },
      { id: 'CAP', label: 'CAP / TOPI' },
      { id: 'BEANIE', label: 'BEANIE' }
    ]
  },
  {
    id: 'BAGS',
    label: 'BAGS',
    description: 'Heavy canvas tote bag & utility sling bag.',
    soonNote: 'Lineup Tote Bag & Sling Bag kanvas 16oz sedang disiapkan untuk rilisan mendatang.',
    subCategories: [
      { id: 'ALL', label: 'ALL BAGS' },
      { id: 'TOTE', label: 'TOTE BAG' },
      { id: 'SLING', label: 'SLING BAG' }
    ]
  },
  {
    id: 'ACCESSORIES',
    label: 'ACCESSORIES',
    description: 'Enamel pin, keychain, patch, dan aksesoris arsip lainnya.',
    soonNote: 'Aksesoris kecil (Enamel Pin Set, Keychain, Stiker Pack) segera menyusul.',
    subCategories: [
      { id: 'ALL', label: 'ALL ACCESSORIES' },
      { id: 'PINS', label: 'ENAMEL PINS' },
      { id: 'KEYCHAIN', label: 'KEYCHAIN' },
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
    stock: 7,
    status: 'READY',
    featured: true,
    colorway: 'Jet Black',
    glow: '#E5DCC5',
    glowAlt: '#C4E4FF',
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
    stock: 3,
    status: 'LOW',
    featured: true,
    colorway: 'Washed Charcoal',
    glow: '#8BC9FF',
    glowAlt: '#DCEFFF',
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
    stock: 8,
    status: 'READY',
    featured: false,
    colorway: 'Washed Charcoal',
    glow: '#E5C99A',
    glowAlt: '#F5EFE0',
    gsm: '240 GSM Washed Heavy Cotton',
    print: 'Soft-Hand Cream Discharge Back Print',
    fit: 'Boxy Drop-Shoulder',
    photoView: 'BACK VIEW',
    defaultSide: 'BACK',
    image: 'assets/boxy-grid-monogram.jpg',
    imageFront: '', // Isi path foto depan asli saat tersedia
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
    stock: 6,
    status: 'READY',
    featured: false,
    colorway: 'Washed Slate Grey',
    glow: '#C43E47',
    glowAlt: '#E68A90',
    gsm: '240 GSM Washed Heavy Cotton',
    print: 'Matte Black Stencil Serif + Crimson Square Mark',
    fit: 'Boxy Drop-Shoulder',
    photoView: 'BACK VIEW',
    defaultSide: 'BACK',
    image: 'assets/boxy-slate-underline.jpg',
    imageFront: '', // Isi path foto depan asli saat tersedia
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
    stock: 4,
    status: 'LOW',
    featured: true,
    colorway: 'Washed Charcoal',
    glow: '#9F84DE',
    glowAlt: '#CBBDF2',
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
    stock: 5,
    status: 'READY',
    featured: false,
    colorway: 'Washed Charcoal',
    glow: '#78B2C2',
    glowAlt: '#B6DCE6',
    gsm: '240 GSM Washed Cotton',
    print: 'High-Detail White Discharge Ink',
    fit: 'Relaxed Boxy Long Sleeve',
    photoView: 'FRONT VIEW',
    defaultSide: 'FRONT',
    image: 'assets/ls-guitar-reaper.jpg',
    imageFront: 'assets/ls-guitar-reaper.jpg',
    imageBack: '', // Isi path foto belakang asli saat tersedia
    imageFocus: 'center 30%',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    sizeChartType: 'ls',
    desc: 'Artikel grafis edisi terbatas bergaya retro metal. Ilustrasi grim reaper memainkan gitar elektrik dengan bilah sabit di atas katun washed charcoal 240GSM.'
  }
];
