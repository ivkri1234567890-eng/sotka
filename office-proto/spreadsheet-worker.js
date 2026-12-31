/* Local dedicated worker; no network beyond pinned same-origin vendor scripts. */
'use strict';
importScripts('/vendor/jszip.js','/vendor/xlsx.js','/core.js');
self.onmessage=e=>{
 try{
  const {kind,files,settings}=e.data;
  const result=self.OfficeQA.spreadsheetCompute(kind,files,settings);
  if(result?.bytes instanceof Uint8Array)self.postMessage({ok:true,result},[result.bytes.buffer]);
  else self.postMessage({ok:true,result});
 }catch(err){self.postMessage({ok:false,error:err?.message||String(err)})}
};
