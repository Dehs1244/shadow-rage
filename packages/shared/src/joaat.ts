const g_namesCache = new Map<number, string>();

export function joaat(input: string): number {
  const s = String(input).toLowerCase();
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h + s.charCodeAt(i)) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  h = (h + (h << 15)) >>> 0;
  if (!g_namesCache.has(h)) {
    g_namesCache.set(h, s);
  }

  return h;
}

export function joaatName(hash: number): string | undefined {
  return g_namesCache.get(hash >>> 0);
}

const COMMON_MODELS = [
  'adder', 
  'elegy', 
  'elegy2', 
  'sultan', 
  'sultanrs', 
  'infernus', 
  'zentorno', 
  't20', 
  'turismor',
  'police', 
  'police2', 
  'police3', 
  'policeb', 
  'ambulance', 
  'firetruk', 
  'taxi', 
  'bus', 
  'coach',
  'faggio', 
  'faggio2', 
  'sanchez', 
  'bati', 
  'akuma', 
  'buffalo', 
  'kuruma', 
  'baller', 
  'granger',
  'burrito', 
  'mule', 
  'pounder', 
  'phantom', 
  'bmx', 
  'scorcher', 
  'maverick', 
  'buzzard', 
  'frogger',
  'mp_m_freemode_01', 
  'mp_f_freemode_01', 
  'a_m_y_skater_01', 
  's_m_y_cop_01',
  'prop_bench_01a', 
  'prop_atm_01', 
  'prop_vend_soda_01', 
  'prop_tool_box_04', 
  'prop_cs_cardbox_01',
];

for (const m of COMMON_MODELS) { 
  var _ = joaat(m);
}

export function toHash(model: number | string): number {
  return typeof model === 'string' ? joaat(model) : model >>> 0;
}
