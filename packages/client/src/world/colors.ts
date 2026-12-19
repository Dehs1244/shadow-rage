// Dehs: [TODO] More and flexible operations with color. 

const VEHICLE: Record<number, string> = {
  0: '#0d1116', 
  1: '#1c1d21', 
  2: '#32383d', 
  3: '#454b4f', 
  4: '#999da0', 
  5: '#c2c4c6',
  6: '#979a97', 
  7: '#637380', 
  8: '#63625c', 
  9: '#3c3f47', 
  10: '#444e54', 
  11: '#1d2129',
  12: '#13181f', 
  27: '#c00e1a', 
  28: '#da1918', 
  29: '#b6111b', 
  30: '#a51e23', 
  31: '#7b1a22',
  35: '#8f2f55', 
  36: '#f69799', 
  38: '#f78616', 
  41: '#d1a338', 
  42: '#ffd859', 
  49: '#132428',
  50: '#122e2b', 
  53: '#155c2d', 
  55: '#66b81f', 
  62: '#0e316d', 
  64: '#47578f', 
  70: '#0b9cf1',
  73: '#2354a1', 
  88: '#ffcf20', 
  89: '#fbe212', 
  111: '#f0f0f0', 
  112: '#e8e8e8', 
  131: '#fcfcfc',
  135: '#f21f99', 
  137: '#df5891', 
  138: '#f6ae20', 
  145: '#621276',
};

const BLIP: Record<number, string> = {
  0: '#ffffff', 
  1: '#e03232', 
  2: '#71cb71', 
  3: '#5db6e5', 
  4: '#f0f0f0', 
  5: '#eec64e',
  6: '#c25050', 
  7: '#9c6eaf', 
  8: '#fe7ac3', 
  9: '#f59d79', 
  10: '#b18f83',
  11: '#8dcea7',
  12: '#71a9af', 
  13: '#d3d1e7', 
  14: '#90637e', 
  15: '#50cbd9', 
  16: '#efb975', 
  17: '#ec953b',
  18: '#7fa6d4', 
  19: '#9b2c83', 
  20: '#c39829', 
  21: '#b6611e', 
  22: '#999999', 
  23: '#ffa5dc',
  24: '#d9f07b', 
  25: '#2d6e3a', 
  26: '#2187d3', 
  27: '#8c38cf', 
  28: '#d1a338', 
  29: '#365cb4',
  38: '#2c6ab8', 
  40: '#4d4d4d', 
  46: '#eec64e', 
  47: '#f1904e', 
  69: '#79bd6c', 
  75: '#e83a5c',
  83: '#a855d9', 
  84: '#5297e2',
};

function hue(i: number): string {
  return `hsl(${(Math.abs(i) * 47) % 360}, 60%, 55%)`;
}

export function vehicleColor(index: number): string {
  return VEHICLE[index] ?? hue(index);
}

export function blipColor(index: number): string {
  return BLIP[index] ?? hue(index);
}

// Dehs: that shit but for now okay.
export function rgbCss(c: number[] | undefined, fallback = '#ffffff'): string {
  if (!Array.isArray(c) || c.length < 3) 
    return fallback;
  
  return `rgb(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0})`;
}
