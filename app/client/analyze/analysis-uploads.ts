// Persist counts only. Identity is by object reference, and only in this tab.
type ImportRow={
  at:string; mode:string; count:number; graded:number|null; duplicates?:number; warnings:number;
};
type ImportData={
  hands:readonly unknown[];
  summary:{graded?:number;duplicateCount?:number};
  warnings?:readonly unknown[];
};
type ImportStore={read:()=>ImportRow[];write:(rows:ImportRow[])=>void;now?:()=>string};
export function createAnalysisUploads({read,write,now=()=>new Date().toISOString()}:ImportStore){
  const rows=read();
  let current:ImportRow|null=null;
  function record(data:ImportData,mode:string){
    const row={
      at:now(), mode,
      count:data.hands.length,
      graded:data.summary.graded??null,
      duplicates:data.summary.duplicateCount??0,
      warnings:data.warnings?.length??0,
    };
    if(row.count>0)current=row;
    rows.unshift(row);
    if(rows.length>100)rows.splice(rows.at(-1)===current?-2:-1,1);
    write(rows);
    return row;
  }
  return {
    record,
    list:()=>rows.map(row=>({
      row,
      state:row===current?'current':row.count>0?'unavailable':'empty',
    })),
  };
}
