export function openTool(tool,lineId){
 const files={dashboard:'line-dashboard.html',connections:'connections.html',pricing:'company-pricing.html',problems:'generator-problems.html'};
 if(!files[tool])throw Error('Unknown tool');
 if(window.parent!==window){window.parent.postMessage({type:'open-management-tool',tool,lineId},'*');return;}
 let base=location.pathname.startsWith('/factoring/')?'http://localhost:5501/':location.origin+'/';
 try{if(location.pathname.startsWith('/factoring/'))base=localStorage.getItem('tools-finance-url')||base;}catch{}
 const url=new URL(files[tool],base);if(lineId)url.searchParams.set('line',lineId);location.href=url.href;
}
