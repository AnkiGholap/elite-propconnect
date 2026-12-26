// Synthetic demo content for local/preview only. Names are fictional; registration numbers are DEMO-prefixed.

export type Cfg = { type: "APARTMENT" | "VILLA" | "PENTHOUSE"; bedrooms: number; label: string; area: number; minCr: number; maxCr: number };

export type DemoBuilder = { key: string; name: string; slug: string; description: string; website: string; contacts: { name: string; role: string; email: string; phone: string }[] };

export type DemoProject = {
  name: string; builder: string; tagline: string; description: string;
  city: string; state: string; locality: string; pincode: string; address: string; lat: number; lng: number;
  status: "UPCOMING" | "NEW_LAUNCH" | "UNDER_CONSTRUCTION" | "READY_TO_MOVE"; possession: string | null; acres: number;
  authority: string; cfgs: Cfg[]; amenities: string[]; landmarks: { name: string; distanceKm: number }[];
  palette: { sky: [string, string]; tower: string; accent: string }; towers: number; floors: number;
};

export const BUILDERS: DemoBuilder[] = [
  {
    key: "halcyon", name: "Halcyon Estates", slug: "halcyon-estates", website: "https://example.com/halcyon",
    description: "Premium residential developer focused on sea-facing and skyline towers across the Mumbai Metropolitan Region. Demo profile.",
    contacts: [{ name: "Rhea Kulkarni", role: "Head of Sales", email: "sales@halcyon.example", phone: "+912240001001" }],
  },
  {
    key: "northwind", name: "Northwind Builders", slug: "northwind-builders", website: "https://example.com/northwind",
    description: "Township and mid-premium apartment developer building large landscaped communities in Pune and Bengaluru. Demo profile.",
    contacts: [{ name: "Arjun Menon", role: "Channel Partner Manager", email: "partners@northwind.example", phone: "+918040002002" }],
  },
  {
    key: "tarangini", name: "Tarangini Realty", slug: "tarangini-realty", website: "https://example.com/tarangini",
    description: "Boutique developer of low-density residences and ready-to-move homes in established neighbourhoods. Demo profile.",
    contacts: [{ name: "Neha Deshpande", role: "Relationship Manager", email: "hello@tarangini.example", phone: "+912040003003" }],
  },
];

export const DEMO_PROJECTS: DemoProject[] = [
  {
    name: "Halcyon Marine Residences", builder: "halcyon", city: "Mumbai", state: "Maharashtra", locality: "Worli", pincode: "400018",
    address: "Dr. Annie Besant Road, Worli", lat: 19.0176, lng: 72.818,
    tagline: "Sea-facing sky residences above Worli's waterfront.",
    description:
      "Two slender towers rise above the Worli seafront, each floor planned around uninterrupted views of the Arabian Sea and the Bandra-Worli Sea Link.\n\nResidences are laid out with deep balconies, double-height entrance lobbies and a private sky lounge on every fifth floor. The podium holds a 25 m lap pool, a spa floor, a residents' library and a landscaped deck sheltered from the sea wind.\n\nA dedicated residents' entrance, valet drop-off and four levels of covered parking keep arrivals unhurried.",
    status: "NEW_LAUNCH", possession: "2029-12", acres: 1.8, authority: "MahaRERA (demo)",
    cfgs: [
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK Sea View", area: 1380, minCr: 6.5, maxCr: 7.8 },
      { type: "APARTMENT", bedrooms: 4, label: "4 BHK Grand", area: 1980, minCr: 10.2, maxCr: 12.4 },
      { type: "PENTHOUSE", bedrooms: 4, label: "4 BHK Sky Residence", area: 2620, minCr: 15, maxCr: 18.5 },
    ],
    amenities: ["Clubhouse", "Swimming pool", "Gymnasium", "Co-working lounge", "Landscaped gardens", "EV charging", "24x7 security", "Covered parking"],
    landmarks: [{ name: "Bandra-Worli Sea Link", distanceKm: 1.1 }, { name: "Lower Parel business district", distanceKm: 3.4 }, { name: "Worli Sea Face promenade", distanceKm: 0.6 }],
    palette: { sky: ["#f3c9a5", "#6c4a6e"], tower: "#2b1a2e", accent: "#d4af77" }, towers: 2, floors: 46,
  },
  {
    name: "Aurelia Park Towers", builder: "halcyon", city: "Mumbai", state: "Maharashtra", locality: "Powai", pincode: "400076",
    address: "Hiranandani Link Road, Powai", lat: 19.1176, lng: 72.906,
    tagline: "Lake-side towers with a 3-acre central park.",
    description:
      "Aurelia Park Towers wraps three residential towers around a three-acre landscaped park, with homes facing either the Powai lake or the green courtyard.\n\nEvery 2 and 3 BHK is planned with a separate utility, a full-height window wall in the living room and cross ventilation. A 6,000 sq. ft. clubhouse, a children's activity zone and a jogging loop that connects to the lakeside promenade complete the campus.\n\nThe nearest metro stop is a short walk, and the Western Express Highway connector is under ten minutes away.",
    status: "UNDER_CONSTRUCTION", possession: "2028-06", acres: 3.2, authority: "MahaRERA (demo)",
    cfgs: [
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 740, minCr: 2.1, maxCr: 2.65 },
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1050, minCr: 3.2, maxCr: 3.95 },
    ],
    amenities: ["Clubhouse", "Swimming pool", "Gymnasium", "Children's play area", "Landscaped gardens", "Jogging track", "24x7 security", "Covered parking"],
    landmarks: [{ name: "Powai Lake", distanceKm: 0.4 }, { name: "Metro station", distanceKm: 1.2 }, { name: "Multi-speciality hospital", distanceKm: 2.0 }],
    palette: { sky: ["#bcd7e6", "#e9d8c4"], tower: "#3d4a52", accent: "#aa8070" }, towers: 3, floors: 38,
  },
  {
    name: "Kestrel Greens", builder: "northwind", city: "Pune", state: "Maharashtra", locality: "Baner", pincode: "411045",
    address: "Baner-Pashan Link Road, Baner", lat: 18.559, lng: 73.7868,
    tagline: "A walkable 5-acre community beside the Baner hills.",
    description:
      "Kestrel Greens is planned as a car-light community: internal streets are pedestrian-first, the podium is entirely green, and everyday needs sit within a five-minute walk of every tower.\n\nTwo- and three-bedroom homes open to private balconies facing the Baner hill range. The clubhouse includes a swimming pool, indoor courts, a co-working lounge and a multipurpose hall for residents' events.\n\nRainwater harvesting, solar-powered common areas and organic waste conversion are built in from the start.",
    status: "UNDER_CONSTRUCTION", possession: "2027-12", acres: 5.4, authority: "MahaRERA (demo)",
    cfgs: [
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 870, minCr: 1.1, maxCr: 1.4 },
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1190, minCr: 1.6, maxCr: 2.0 },
    ],
    amenities: ["Clubhouse", "Swimming pool", "Jogging track", "Indoor games room", "Rainwater harvesting", "Multipurpose hall", "Co-working lounge", "Children's play area"],
    landmarks: [{ name: "Baner hill biodiversity park", distanceKm: 0.9 }, { name: "Technology park", distanceKm: 4.2 }, { name: "International school", distanceKm: 1.6 }],
    palette: { sky: ["#cfe3cf", "#f0e6c8"], tower: "#46604a", accent: "#7a5a22" }, towers: 4, floors: 22,
  },
  {
    name: "Meridian Orchard Heights", builder: "northwind", city: "Bengaluru", state: "Karnataka", locality: "Whitefield", pincode: "560066",
    address: "ITPL Main Road, Whitefield", lat: 12.9698, lng: 77.75,
    tagline: "Garden-level living minutes from the Whitefield tech corridor.",
    description:
      "Set on 6.5 acres with a 2-acre orchard garden at its centre, Meridian Orchard Heights offers 2 and 3 BHK homes with generous balconies and east-west light.\n\nA 30,000 sq. ft. club level houses a pool, a gym, squash and badminton courts, and a quiet reading room. Visitor parking, a retail arcade and a creche are placed at the periphery so the residential core stays calm.\n\nThe upcoming metro terminus is under 2.5 km away, with the ITPL campuses a short drive.",
    status: "UNDER_CONSTRUCTION", possession: "2028-03", acres: 6.5, authority: "K-RERA (demo)",
    cfgs: [
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 1060, minCr: 1.3, maxCr: 1.65 },
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1490, minCr: 1.95, maxCr: 2.5 },
      { type: "VILLA", bedrooms: 4, label: "4 BHK Garden Villa", area: 2750, minCr: 4.2, maxCr: 5.1 },
    ],
    amenities: ["Clubhouse", "Swimming pool", "Gymnasium", "Co-working lounge", "Children's play area", "Power backup", "Landscaped gardens", "EV charging"],
    landmarks: [{ name: "Metro terminus (under construction)", distanceKm: 2.4 }, { name: "ITPL tech campus", distanceKm: 3.1 }, { name: "Super-speciality hospital", distanceKm: 2.7 }],
    palette: { sky: ["#f6e2b8", "#c9a37a"], tower: "#5a3b2e", accent: "#410d1c" }, towers: 3, floors: 26,
  },
  {
    name: "Northgate Residency", builder: "tarangini", city: "Bengaluru", state: "Karnataka", locality: "Hebbal", pincode: "560024",
    address: "Bellary Road, Hebbal", lat: 13.0358, lng: 77.597,
    tagline: "Ready-to-move homes beside the Hebbal lake.",
    description:
      "Northgate Residency is a completed community of two low-rise blocks with occupancy certificate in hand, offering ready-to-move 2 and 3 BHK homes.\n\nThe homes are east-facing with large utility balconies and vitrified flooring throughout. Shared facilities include a pool, gym, a multipurpose hall and a landscaped senior-citizens' corner.\n\nBellary Road and the airport corridor are within easy reach, and the Hebbal flyover junction is a short drive.",
    status: "READY_TO_MOVE", possession: null, acres: 2.6, authority: "K-RERA (demo)",
    cfgs: [
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 1110, minCr: 1.5, maxCr: 1.8 },
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1560, minCr: 2.2, maxCr: 2.75 },
    ],
    amenities: ["Swimming pool", "Gymnasium", "Multipurpose hall", "24x7 security", "Power backup", "Senior citizens' corner", "Covered parking", "Rainwater harvesting"],
    landmarks: [{ name: "Hebbal lake", distanceKm: 0.7 }, { name: "Hebbal flyover", distanceKm: 1.0 }, { name: "Kempegowda airport road", distanceKm: 11 }],
    palette: { sky: ["#dfe8f0", "#f4ece0"], tower: "#7b6a5a", accent: "#1f4e79" }, towers: 2, floors: 14,
  },
];
