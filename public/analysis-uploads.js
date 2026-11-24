// Persist counts only. Identity is by object reference, and only in this tab.
export function createAnalysisUploads({read,write,now=()=>new Date().toISOString()}){
  const rows=read();
  let current=null;
  function record(data,mode){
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
