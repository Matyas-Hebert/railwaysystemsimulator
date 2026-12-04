// Counts completed passenger journeys once per company, plus every boarding.
export function createCompanySummary(network) {
 const rows=new Map();
 const get=company=>{if(!rows.has(company))rows.set(company,{company,passengerJourneys:0,boardings:0,passengerKm:0});return rows.get(company);};
 const companyByLine=new Map(network.trips.map(t=>[t.lineID,t.company]));
 for(const company of companyByLine.values())get(company);
 return {
  record(kind,journey){
   if(kind!=="journeys")return;
   const seen=new Set();
   for(const leg of journey.legs){const company=companyByLine.get(leg.lineID);if(company===undefined)throw new Error(`Unknown company for line ${leg.lineID}`);get(company).boardings+=journey.count;seen.add(company);}
   for(const company of seen)get(company).passengerJourneys+=journey.count;
  },
  finish(profitability){
   for(const row of rows.values())row.passengerKm=0;
   for(const [lineID,pools] of network.sectionPools)for(const pool of pools)if(pool)get(companyByLine.get(lineID)).passengerKm+=pool.passengers*pool.distance;
   for(const row of rows.values()){
    const lines=profitability.filter(line=>line.company===row.company);
    row.lineCount=lines.length;row.dailyRevenue=lines.reduce((sum,line)=>sum+line.dailyRevenue,0);
    row.dailyOperatingCost=lines.every(line=>Number.isFinite(line.dailyOperatingCost))?lines.reduce((sum,line)=>sum+line.dailyOperatingCost,0):null;
    row.dailyProfit=row.dailyOperatingCost===null?null:row.dailyRevenue-row.dailyOperatingCost;
   }
   return [...rows.values()].sort((a,b)=>a.company.localeCompare(b.company));
  }
 };
}
