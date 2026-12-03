export const defaultColors = {
  call:'#398861', check:'#469481', fold:'#3f7197', raise:'#ac5655',
  small:'#b77f55', medium:'#ab5f59', large:'#8d517b', overbet:'#644f9c',
  range:'#98dcb0', gradientStart:'#263e31', gradientEnd:'#74c9a0',
  oop:'#6d84c3', ip:'#e4a36c', oopPlus:'#a683cf',
} as const;
export type ColorName = keyof typeof defaultColors;
export type Appearance = {
  version:1;
  theme:'dark'|'light';
  colors:Record<ColorName,string>;
};
export const appearanceKey='rw-v1-appearance-preview';
const keys=Object.keys(defaultColors) as ColorName[];
const hex=/^#[0-9a-f]{6}$/i;

export function defaultAppearance():Appearance {
  return {version:1,theme:'dark',colors:{...defaultColors}};
}

export function parseAppearance(text:string):Appearance|null {
  if(text.length>8192)return null;
  try {
    const value:unknown=JSON.parse(text);
    if(!value||typeof value!=='object'||Array.isArray(value))return null;
    const {version,theme,colors,...rest}=value as Record<string,unknown>;
    if(Object.keys(rest).length!==0||version!==1||(theme!=='dark'&&theme!=='light')||
      !colors||typeof colors!=='object'||Array.isArray(colors))return null;
    const values=colors as Record<string,unknown>;
    if(Object.keys(values).length!==keys.length)return null;
    const normalized=defaultAppearance();
    normalized.theme=theme;
    for(const name of keys){
      const color=Object.hasOwn(values,name)?values[name]:undefined;
      if(typeof color!=='string'||!hex.test(color))return null;
      normalized.colors[name]=color.toLowerCase();
    }
    return normalized;
  }catch{return null;}
}
