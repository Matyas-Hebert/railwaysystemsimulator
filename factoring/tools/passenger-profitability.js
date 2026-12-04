// Fractions use daily vehicle-km across both directions, including shortened trips.
export function accelerationBreakdown(row,config) {
 const b=row.costBasis,cost=config.trainTypes[row.type];
 const distance=b?b.acceleratingKm+b.runningKm:0;
 const accelerationDistanceShare=distance>0?b.acceleratingKm/distance:null;
 const dailyAccelerationCost=b&&cost?(config.locomotiveFactor*b.acceleratingKm+config.carriageFactor*b.capacityAcceleratingKm/config.seatsPerCarriage)*cost.accelerationPricePerKm:null;
 return {accelerationDistanceShare,dailyAccelerationCost,accelerationCostShare:dailyAccelerationCost!==null&&row.dailyOperatingCost>0?dailyAccelerationCost/row.dailyOperatingCost:null};
}
export function averageOperatingCostPerKm(row) {
 const distance=row.costBasis?row.costBasis.acceleratingKm+row.costBasis.runningKm:row.dailyVehicleKm;
 return Number.isFinite(distance)&&distance>0&&Number.isFinite(row.dailyOperatingCost)?row.dailyOperatingCost/distance:null;
}
// Aggregate only at line-pair level. Costs cover the same within-day sections as occupancy.
export function calculateLineProfitability(network, lineTypes, config) {
 const results=new Map(),rates=new Map();
 const get=trip=>{
  const id=Math.floor(trip.lineID/2)*2;
  if(!results.has(id))results.set(id,{lineID:id,lineIDs:[],company:trip.company,number:trip.number,type:lineTypes[trip.type]?.code,dailyOperatingCost:0,dailyRevenue:0,dailyProfit:0,modeledTrips:0,costStatus:"calculated",costBasis:{acceleratingKm:0,runningKm:0,capacityAcceleratingKm:0,capacityRunningKm:0}});
  const result=results.get(id);if(!result.lineIDs.includes(trip.lineID))result.lineIDs.push(trip.lineID);return result;
 };
 for(const trip of network.trips){
  const result=get(trip),type=lineTypes[trip.type],cost=config.trainTypes[type.code];rates.set(trip.lineID,trip.rate);
  if(!cost){result.costStatus="not-configured";result.dailyOperatingCost=null;result.dailyProfit=null;}
  let hasSection=false,distanceCost=0;
  for(let i=trip.start;i<trip.end;i++){
   if(trip.offset+trip.stops[i].dep<0||trip.offset+trip.stops[i+1].arr>=network.dayEnd)continue;
   hasSection=true;
   {
    const distance=Number(trip.stops[i+1].dist);
    const accelerating=Math.min(distance/2,type.maxSpeedKmh**2/(2*type.accelerationKmhPerHourSquared));
    result.costBasis.acceleratingKm+=accelerating;
    result.costBasis.runningKm+=distance-accelerating;
    result.costBasis.capacityAcceleratingKm+=trip.capacity*accelerating;
    result.costBasis.capacityRunningKm+=trip.capacity*(distance-accelerating);
    if(cost)distanceCost+=accelerating*cost.accelerationPricePerKm+(distance-accelerating)*cost.runningPricePerKm;
   }
  }
  if(!hasSection)continue;
  result.modeledTrips++;
  if(cost&&result.dailyOperatingCost!==null){
   const multiplier=config.locomotiveFactor+config.carriageFactor*trip.capacity/config.seatsPerCarriage;
   result.dailyOperatingCost+=cost.startupPrice+multiplier*distanceCost;
  }
 }
 for(const [lineID,pools] of network.sectionPools){
  const result=results.get(Math.floor(lineID/2)*2);
  for(const pool of pools)if(pool)result.dailyRevenue+=pool.passengers*pool.distance*rates.get(lineID);
 }
 for(const result of results.values()){
  result.dailyVehicleKm=result.costBasis.acceleratingKm+result.costBasis.runningKm;
  result.averageOperatingCostPerKm=averageOperatingCostPerKm(result);
  Object.assign(result,accelerationBreakdown(result,config));
  result.lineIDs.sort((a,b)=>a-b);
  if(result.dailyOperatingCost!==null)result.dailyProfit=result.dailyRevenue-result.dailyOperatingCost;
 }
 return [...results.values()].sort((a,b)=>a.lineID-b.lineID);
}

export function repriceLine(row,config){
 const cost=config.trainTypes[row.type];
 if(!cost)return {...row,...accelerationBreakdown({...row,dailyOperatingCost:null},config),dailyOperatingCost:null,dailyProfit:null,averageOperatingCostPerKm:null,costStatus:"not-configured"};
 const b=row.costBasis;
 if(!b||![b.acceleratingKm,b.runningKm,b.capacityAcceleratingKm,b.capacityRunningKm,row.modeledTrips,row.dailyRevenue].every(Number.isFinite))throw new Error(`Missing or invalid cost basis for line ${row.lineID}.`);
 const accelerating=config.locomotiveFactor*b.acceleratingKm+config.carriageFactor*b.capacityAcceleratingKm/config.seatsPerCarriage;
 const running=config.locomotiveFactor*b.runningKm+config.carriageFactor*b.capacityRunningKm/config.seatsPerCarriage;
 const dailyOperatingCost=row.modeledTrips*cost.startupPrice+accelerating*cost.accelerationPricePerKm+running*cost.runningPricePerKm;
 const updated={...row,dailyOperatingCost,dailyProfit:row.dailyRevenue-dailyOperatingCost,dailyVehicleKm:b.acceleratingKm+b.runningKm,costStatus:"calculated"};
 return {...updated,...accelerationBreakdown(updated,config),averageOperatingCostPerKm:averageOperatingCostPerKm(updated)};
}
