/** Keyboard travel inside the disclosure. Tab remains a normal browser action. */
export function navigationLinkIndex(key:string,current:number,count:number):number|null {
  if(!Number.isInteger(count)||count<1)return null;
  if(key==='Home')return 0;
  if(key==='End')return count-1;
  if(key==='ArrowDown')return current<0||current>=count-1?0:current+1;
  if(key==='ArrowUp')return current<=0||current>=count?count-1:current-1;
  return null;
}
