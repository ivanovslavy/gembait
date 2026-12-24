const allProducts = [
  {
    slug: 'gembapay',
    name: 'GembaPay',
    status: 'live',
    statusNote: 'cards, PayPal & Tap to Pay',
    featured: true,
    order: 1,
    category: 'payments',
    audience: ['merchants', 'e-commerce', 'SaaS businesses', 'developers'],
    appUrl: 'https://gembapay.com',
    appLabel: 'Visit gembapay.com',
    githubUrl: null,
    githubNote: null,
    tech: ['Node.js', 'Express', 'React', 'PostgreSQL', 'Prisma', 'Stripe Connect', 'PayPal'],
    networks: [],
    contracts: [],
    metrics: [],
    tags: ['Stripe', 'PayPal', 'Tap to Pay', 'Subscriptions', '70 currencies'],
    partners: [
      { name: 'Stripe', type: 'payment' },
      { name: 'PayPal', type: 'payment' },
      { name: 'WooCommerce', type: 'ecosystem' }
    ],
    certifications: [
      { label: 'Payment rails', result: 'Card and PayPal payments executed by Stripe and PayPal' },
      { label: 'Merchant verification', result: 'Business register, VIES and sanctions checks via Gemba Verify; ID document and live selfie via Stripe Identity' }
    ],
    caseStudy: { hasWhatWeAre: true, hasSecurity: true, hasArchitecture: true, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'gembapay'
  },
  {
    slug: 'gembaticket',
    name: 'GembaTicket',
    status: 'testnet',
    statusNote: 'on GembaBlockchain Testnet',
    featured: true,
    order: 3,
    category: 'web3',
    audience: ['event organizers', 'venues', 'ticketing platforms'],
    appUrl: 'https://gembaticket.com',
    appLabel: 'Visit GembaTicket',
    githubUrl: null,
    githubNote: null,
    tech: ['Solidity 0.8.28', 'Hardhat', 'OpenZeppelin v5', 'ERC721', 'ERC1155', 'EIP-1167', 'Node.js', 'Express', 'PostgreSQL', 'Redis', 'IPFS', 'React', 'Tailwind'],
    networks: [
      { name: 'GembaBlockchain', chainId: 821207, ready: ['GembaBlockchain'] }
    ],
    contracts: [],
    // Live, auto-updating stats from the GembaTicket public API (see ProductDetail).
    metrics: [
      { statKey: 'events', value: '—', label: 'Total events' },
      { statKey: 'ticketsSold', value: '—', label: 'Tickets sold' },
      { statKey: 'revenue', prefix: '€', value: '—', label: 'Revenue' }
    ],
    tags: ['Ticketing', 'NFT', 'GembaBlockchain', '0 fees', 'Invisible blockchain', 'GembaPay', 'Privacy-first', 'QR rotation'],
    partners: [
      { name: 'GembaPay', type: 'payments', url: 'https://gembapay.com' },
      { name: 'OpenZeppelin', type: 'security', url: 'https://openzeppelin.com' },
      { name: 'GembaBlockchain', type: 'blockchain', url: 'https://gembachain.io' },
      { name: 'IPFS / Pinata', type: 'storage', url: 'https://ipfs.tech' }
    ],
    certifications: [
      { label: 'Slither + Mythril audit', result: 'Completed on v2 contracts, no critical findings' },
      { label: 'Zero custody', result: 'No private keys stored for users, no escrow balance held' }
    ],
    caseStudy: { hasWhatWeAre: false, hasSecurity: true, hasArchitecture: true, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'gembaticket'
  },
  {
    slug: 'educhain',
    name: 'EduChain',
    status: 'testnet',
    statusNote: 'testnet only — no real funds',
    featured: true,
    order: 7,
    category: 'education',
    audience: ['schools', 'teachers', 'students', 'EU educational institutions'],
    appUrl: 'https://educhain.gembait.com',
    appLabel: 'Visit Educhain Dapp',
    githubUrl: 'https://github.com/ivanovslavy/EduChain',
    githubNote: 'Open source (MIT) — contracts and frontend',
    tech: ['Solidity 0.8.28', 'OpenZeppelin v5', 'Hardhat', 'Foundry', 'React 19', 'TypeScript', 'Vite', 'wagmi', 'viem', 'ethers v6', 'IPFS (self-hosted)'],
    networks: [
      { name: 'GembaBlockchain Testnet', chainId: 821207, ready: [] }
    ],
    // Source of truth: github.com/ivanovslavy/EduChain src/contracts/addresses.json
    // (versions = each contract's on-chain VERSION constant, checked 2026-12-05).
    contracts: [
      { label: 'Whitelist v2.0', address: '0x76D8ddb79F91df2FB494Ef5375A67F778860AcFE', chain: 'GembaBlockchain', explorerUrl: 'https://testnet.gembascan.io/address/0x76D8ddb79F91df2FB494Ef5375A67F778860AcFE' },
      { label: 'GameToken (ERC-20) v2.0', address: '0x7C9FFE16984b4fd7d006E806ce60C80d1089caA9', chain: 'GembaBlockchain', explorerUrl: 'https://testnet.gembascan.io/address/0x7C9FFE16984b4fd7d006E806ce60C80d1089caA9' },
      { label: 'GameNFTPredefined v2.0', address: '0x8c05d9Ff72a1053b838BC7a945Aa203d700F0371', chain: 'GembaBlockchain', explorerUrl: 'https://testnet.gembascan.io/address/0x8c05d9Ff72a1053b838BC7a945Aa203d700F0371' },
      { label: 'GameNFTCustom v2.0', address: '0x8838300d9F56d463E90356403E1E479a6DA62cFf', chain: 'GembaBlockchain', explorerUrl: 'https://testnet.gembascan.io/address/0x8838300d9F56d463E90356403E1E479a6DA62cFf' },
      { label: 'TokenMarketplace v2.1', address: '0xF446BF11aB9Fb4f717155f4dc6C3F1445F5C27c1', chain: 'GembaBlockchain', explorerUrl: 'https://testnet.gembascan.io/address/0xF446BF11aB9Fb4f717155f4dc6C3F1445F5C27c1' },
      { label: 'TrackingContract v2.0', address: '0x9f5349e8514726b394fDEcEf16C1E8122f909397', chain: 'GembaBlockchain', explorerUrl: 'https://testnet.gembascan.io/address/0x9f5349e8514726b394fDEcEf16C1E8122f909397' },
      { label: 'ETHFaucet v3.0', address: '0xd2e6d54aa0597992fb1945f7d97EFA817AB79700', chain: 'GembaBlockchain', explorerUrl: 'https://testnet.gembascan.io/address/0xd2e6d54aa0597992fb1945f7d97EFA817AB79700' },
      { label: 'CertificateRegistry (soulbound ERC-721)', address: '0x88f09c990E75958A84c4920a6AA03587Aa2DBdF4', chain: 'GembaBlockchain', explorerUrl: 'https://testnet.gembascan.io/address/0x88f09c990E75958A84c4920a6AA03587Aa2DBdF4' }
    ],
    // Former static "4 participants / 32 NFTs" removed: it never updated (live stats are on educhain.gembait.com).
    metrics: [],
    tags: ['Education', 'Web3', 'EU', 'Open source', 'Sandbox', 'GDPR', 'GembaBlockchain'],
    partners: [
      { name: 'GembaBlockchain', type: 'blockchain' },
      { name: 'IPFS (self-hosted)', type: 'storage' },
      { name: 'OpenZeppelin', type: 'security' }
    ],
    certifications: [],
    caseStudy: { hasWhatWeAre: true, hasSecurity: false, hasArchitecture: true, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'educhain'
  },
  {
    slug: 'permitiv',
    name: 'Permitiv — foundation of project Atlas',
    status: 'in-development',
    featured: false,
    order: 6,
    category: 'saas',
    audience: ['industrial companies', 'refinery operators', 'workforce managers'],
    appUrl: 'https://permitiv.com',
    appLabel: 'Visit permitiv.com',
    githubUrl: null,
    githubNote: null,
    tech: ['React', 'Node.js', 'PostgreSQL', 'Docker', 'AI assistant'],
    networks: [],
    contracts: [],
    metrics: [],
    tags: ['SaaS', 'Modular', 'Industrial', 'Docker', 'Self-host'],
    partners: [],
    certifications: [],
    caseStudy: { hasWhatWeAre: false, hasSecurity: false, hasArchitecture: true, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'permitiv'
  },
  {
    slug: 'gembablockchain',
    name: 'GembaBlockchain',
    status: 'testnet',
    statusNote: 'testnet only — no mainnet',
    featured: true,
    order: 2,
    category: 'web3',
    audience: ['public institutions', 'municipalities', 'organizations', 'validators', 'developers'],
    appUrl: 'https://gembachain.io',
    appLabel: 'Visit gembachain.io',
    // [crypto-blackout 2026-12-23] repo temporarily private — restore: githubUrl: 'https://github.com/ivanovslavy/GembaBlockchain',
    githubUrl: null,
    githubNote: null,
    tech: ['Cosmos SDK', 'Cosmos EVM', 'CometBFT', 'Go', 'Solidity', 'EVM', 'Blockscout'],
    networks: [
      { name: 'GembaBlockchain Testnet', chainId: 821207, ready: [] }
    ],
    contracts: [],
    metrics: [
      { value: '0%', label: 'Inflation' },
      { value: '821207', label: 'EVM chainId' },
      { value: '4', label: 'Validators live' }
    ],
    tags: ['Cosmos SDK', 'EVM', 'Proof-of-Stake', 'Permissionless', 'Zero inflation', 'Testnet', 'CometBFT'],
    partners: [
      { name: 'Cosmos EVM', type: 'framework' },
      { name: 'CometBFT', type: 'consensus' },
      { name: 'Blockscout', type: 'explorer' },
      { name: 'OpenZeppelin', type: 'security' }
    ],
    certifications: [
      { label: 'Consensus', result: 'CometBFT BFT Proof-of-Stake, instant finality, no reorgs' },
      { label: 'Supply', result: 'Fixed test-coin supply, 0% inflation — mint module disabled' },
      { label: 'EVM', result: 'Full EVM compatibility (standard Ethereum tooling), chainId 821207' }
    ],
    caseStudy: { hasWhatWeAre: true, hasSecurity: true, hasArchitecture: true, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'gembablockchain'
  },
  {
    slug: 'gembapass',
    name: 'GembaPass',
    status: 'testnet',
    statusNote: 'on GembaBlockchain Testnet',
    featured: true,
    order: 4,
    category: 'web3',
    audience: ['companies', 'public institutions', 'HR & facilities', 'employees'],
    appUrl: 'https://gembapass.com',
    appLabel: 'Visit gembapass.com',
    githubUrl: null,
    githubNote: 'Private repository',
    tech: ['Solidity 0.8.24', 'Foundry', 'OpenZeppelin v5', 'ERC-1155', 'Node.js', 'Express', 'Prisma', 'PostgreSQL', 'Redis', 'IPFS', 'React', 'Vite', 'ethers v6'],
    networks: [
      { name: 'GembaBlockchain Testnet', chainId: 821207, ready: [] }
    ],
    contracts: [
      { label: 'GembaAccessPass', address: '0x1B72b95588B75925B59715d582504C9D42594899', chain: 'GembaBlockchain Testnet', explorerUrl: 'https://testnet.gembascan.io/address/0x1B72b95588B75925B59715d582504C9D42594899' }
    ],
    metrics: [
      { value: '1-click', label: 'Issue / revoke' },
      { value: '0', label: 'Wallets for staff' },
      { value: 'Soulbound', label: 'Access NFT' },
      { value: 'Multi-tenant', label: 'Cloud + on-prem' }
    ],
    tags: ['Access control', 'Managed credentials', 'Invisible infrastructure', 'GDPR', 'Subscription', 'Testnet'],
    partners: [
      { name: 'GembaBlockchain', type: 'blockchain' },
      { name: 'GembaPay', type: 'payments' },
      { name: 'IPFS', type: 'storage' },
      { name: 'OpenZeppelin', type: 'security' }
    ],
    certifications: [
      { label: 'Soulbound', result: 'Non-transferable; issuer-only mint and force-burn' },
      { label: 'No PII on-chain', result: 'Identity & logs off-chain (PostgreSQL RLS), GDPR-erasable' },
      { label: 'Source code', result: 'GembaAccessPass verified on GembaScan' }
    ],
    caseStudy: { hasWhatWeAre: true, hasSecurity: true, hasArchitecture: true, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'gembapass'
  },
  {
    // Added 2026-12-25: free proof-of-existence service on GembaBlockchain (live on the public testnet).
    slug: 'gembachain-proof',
    name: 'GembaChain Proof',
    status: 'testnet',
    statusNote: 'free · on GembaBlockchain Testnet',
    featured: true,
    order: 10,
    category: 'web3',
    audience: ['freelancers & creators', 'small businesses', 'lawyers & consultants', 'researchers', 'anyone who needs to prove a file existed'],
    appUrl: 'https://proof.gembachain.io',
    appLabel: 'Visit proof.gembachain.io',
    githubUrl: null,
    githubNote: 'Private repository',
    tech: ['Solidity 0.8.39', 'OpenZeppelin 5', 'Foundry', 'Web Crypto (SHA-256)', 'Node.js', 'Express', 'ethers v6', 'SQLite', 'PDFKit'],
    networks: [
      { name: 'GembaBlockchain Testnet', chainId: 821207, ready: [] }
    ],
    contracts: [
      { label: 'GembaProofRegistry', address: '0x51aB4b407674ed4d002Aa98dEB6C01143C5521Db', chain: 'GembaBlockchain Testnet', explorerUrl: 'https://testnet.gembascan.io/address/0x51aB4b407674ed4d002Aa98dEB6C01143C5521Db' }
    ],
    metrics: [
      { value: 'Free', label: 'We pay the gas' },
      { value: 'SHA-256', label: 'Hashed in your browser' },
      { value: '20/day', label: 'Free records per account' },
      { value: 'PDF', label: 'BG + EN certificate with QR' }
    ],
    tags: ['Proof of existence', 'Timestamp', 'SHA-256', 'Certificate', 'Free', 'Testnet'],
    partners: [
      { name: 'GembaBlockchain', type: 'blockchain', url: 'https://gembachain.io' },
      { name: 'GembaScan', type: 'explorer', url: 'https://gembascan.io' },
      { name: 'OpenZeppelin', type: 'security' }
    ],
    certifications: [
      { label: 'Write-once', result: 'A record can never be changed or deleted; the contract has no upgrade path' },
      { label: 'Privacy', result: 'Only the SHA-256 fingerprint reaches the chain — the file never leaves your device' },
      { label: 'Source code', result: 'GembaProofRegistry verified on GembaScan; 36 tests incl. fuzz and invariants' }
    ],
    caseStudy: { hasWhatWeAre: true, hasSecurity: true, hasArchitecture: true, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'gembachainproof'
  },
  {
    slug: 'gembarecords',
    name: 'GEMBA RECORDS Radio',
    status: 'live',
    statusNote: 'in production',
    featured: true,
    order: 14,
    category: 'saas',
    audience: ['the GembaIT team', 'music lovers', 'anyone who wants a good-mood soundtrack at work'],
    appUrl: 'https://radio.gembarecords.com',
    appLabel: 'Listen live',
    githubUrl: null,
    githubNote: null,
    // Extra hero CTAs beyond the live app + GitHub (download / store links).
    extraLinks: [
      { label: 'Download for Android (APK)', url: '/downloads/GembaRadio.apk', external: false, download: true },
      { label: 'Download for Android TV (APK)', url: '/downloads/GembaRadioTV.apk', external: false, download: true }
    ],
    tech: ['React', 'Vite', 'HLS / hls.js', 'PWA', 'Capacitor (Android)', 'AzuraCast', 'Apache', 'Cloudflare'],
    networks: [],
    contracts: [],
    metrics: [
      { value: '3', label: 'Live stations' },
      { value: '24/7', label: 'Always on' },
      { value: 'Free', label: 'No account, no ads' },
      { value: 'PWA', label: 'Installable in-browser' }
    ],
    tags: ['Radio', 'Live', 'Free', '24/7', 'Electronic', 'Hip-Hop', 'Classic', 'PWA', 'Android'],
    partners: [
      { name: 'AzuraCast', type: 'streaming' },
      { name: 'Cloudflare', type: 'cdn' },
      { name: 'GembaIT', type: 'maker', url: 'https://gembait.com' }
    ],
    certifications: [],
    caseStudy: { hasWhatWeAre: true, hasSecurity: false, hasArchitecture: true, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'gembarecords'
  },
  {
    slug: 'gembakitchen',
    name: 'GembaKitchen',
    status: 'live',
    statusNote: 'in production',
    featured: true,
    order: 5,
    category: 'saas',
    audience: ['restaurants', 'professional kitchens', 'cafés', 'catering businesses', 'home cooks'],
    appUrl: 'https://gembakitchen.com',
    appLabel: 'Visit gembakitchen.com',
    githubUrl: null,
    githubNote: 'Private repository',
    tech: ['Node.js', 'Express', 'Prisma', 'PostgreSQL', 'React', 'Vite', 'Claude AI', 'ElevenLabs', 'GembaPay'],
    networks: [],
    contracts: [],
    metrics: [
      { value: 'AI', label: 'Voice assistant (EN/BG)' },
      { value: '64+', label: 'Cookbook recipes' },
      { value: 'Multi-tenant', label: 'Isolated per kitchen' },
      { value: '72h', label: 'Free trial' }
    ],
    tags: ['SaaS', 'AI assistant', 'Voice', 'Inventory', 'Recipes', 'Food-cost', 'Multi-tenant', 'GembaPay'],
    partners: [
      { name: 'Claude (Anthropic)', type: 'ai' },
      { name: 'ElevenLabs', type: 'voice' },
      { name: 'GembaPay', type: 'payments', url: 'https://gembapay.com' },
      { name: 'PostgreSQL', type: 'database' }
    ],
    certifications: [
      { label: 'Tenant isolation', result: 'Per-restaurant data separation in a dedicated database' },
      { label: 'AI assistant', result: 'Claude function-calling over your own kitchen data; voice in EN + BG' },
      { label: 'Billing', result: 'GembaPay subscriptions — 72h free trial, no card data stored' }
    ],
    caseStudy: { hasWhatWeAre: true, hasSecurity: true, hasArchitecture: true, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'gembakitchen'
  },
  {
    // Added 2026-12-05 (brand brief: GEMBA IT product list). Facts from gembasites.com/llms.txt.
    slug: 'gembasites',
    name: 'GembaSites',
    status: 'live',
    statusNote: 'in production',
    featured: false,
    order: 8,
    category: 'saas',
    audience: ['small businesses', 'local businesses', 'restaurants', 'clinics', 'service companies'],
    appUrl: 'https://gembasites.com',
    appLabel: 'Visit gembasites.com',
    githubUrl: null,
    githubNote: null,
    tech: ['React', 'Next.js', 'Node.js', 'Cloudflare Turnstile'],
    networks: [],
    contracts: [],
    metrics: [],
    tags: ['Websites', 'Small business', 'Bulgaria', 'Fixed price', 'Hosting', 'Support'],
    partners: [],
    certifications: [],
    caseStudy: { hasWhatWeAre: false, hasSecurity: false, hasArchitecture: false, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'gembasites'
  },
  {
    // Re-listed 2026-12-05 (brand brief). Facts from nftviewer.gembait.com/llms.txt
    // (Alchemy NFT API since 2026-11-10; the pre-August Moralis copy is NOT reused).
    slug: 'nftviewer',
    name: 'NFTViewer',
    status: 'live',
    statusNote: 'in production',
    featured: false,
    order: 9,
    category: 'web3',
    audience: ['NFT collectors', 'developers', 'support teams'],
    appUrl: 'https://nftviewer.gembait.com',
    appLabel: 'Open NFTViewer',
    githubUrl: null,
    githubNote: null,
    tech: ['React', 'Vite', 'Node.js', 'Express', 'ethers.js v6', 'Alchemy NFT API', 'Blockscout'],
    networks: [],
    contracts: [],
    metrics: [],
    tags: ['NFT', 'Gallery', 'Multi-chain', 'Read-only', 'No wallet connect'],
    partners: [
      { name: 'Alchemy', type: 'indexer' },
      { name: 'Blockscout', type: 'explorer' }
    ],
    certifications: [],
    caseStudy: { hasWhatWeAre: false, hasSecurity: false, hasArchitecture: false, hasUseCases: true, hasFeatures: true, hasProblem: true, hasSolution: true },
    screenshots: [],
    i18nKey: 'nftviewer'
  }
];

// [crypto-blackout 2026-08-09]
// Продуктите с `hidden: true` остават в този файл, в git и във всички преводи.
// Те просто не се сервират: няма карта, няма страница, няма запис в sitemap, няма OG.
// Връщат се с махане на един флаг.
export const products = allProducts.filter(p => !p.hidden);
export { allProducts };

export const getProductBySlug = (slug) => products.find(p => p.slug === slug);
export const getFeaturedProducts = () => products.filter(p => p.featured).sort((a, b) => a.order - b.order);
export const getProductsByCategory = (category, excludeSlug) =>
  products.filter(p => p.category === category && p.slug !== excludeSlug).sort((a, b) => a.order - b.order);
