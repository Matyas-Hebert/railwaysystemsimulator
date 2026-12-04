import {seededRandom} from "./passenger-day-model.js";
import {buildConnections,allocateDestinations} from "./passenger-batch-model-optimized.js";
import {createNativeRouter} from "./passenger-native-router.js";
export {generateOriginBatches} from "./passenger-batch-model-optimized.js";

function legsFor(label){const legs=[];while(label?.leg){legs.push(label.leg);label=label.previous;}return legs.reverse();}
// Count repeated use of the same daily section within one itinerary.
function sectionUses(network,legs){const uses=new Map();for(const leg of legs){const trip=network.trips[leg.trip];for(let i=leg.from;i<leg.to;i++){const pool=trip.sections[i];uses.set(pool,(uses.get(pool)??0)+1);}}return uses;}
function remainingCapacity(usesByPool){let capacity=Infinity;for(const [pool,uses] of usesByPool)capacity=Math.min(capacity,Math.floor((pool.seats-pool.passengers)/uses));return capacity;}

function distance(a,b){const rad=x=>x*Math.PI/180;const h=Math.sin(rad(b.lat-a.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lon-a.lon)/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
export async function assignOriginBatches(network,batches,{stations,seed=1,maxRounds=30,onProgress,retainDetails=true,onRecord,...searchOptions}={}){
    const connections=buildConnections(network),random=seededRandom(seed),stationStats=new Map();
    const station=id=>{if(!stationStats.has(id))stationStats.set(id,{id,requested:0,started:0,ended:0,transfers:0,unserved:0});return stationStats.get(id);};
    const totals={requested:0,transported:0,unserved:0,noRoute:0,searchLimit:0,rerouteLimit:0,assignedGroups:0,searches:0,destinationGroups:0};
    if (!retainDetails && typeof onRecord !== "function") throw new Error("An onRecord sink is required when retainDetails is false.");
    const journeys=[],unserved=[],destinationDemand=[];
    const detailArrays={journeys,unserved,destinationDemand};
    const record=(kind,row)=>{if(retainDetails)detailArrays[kind].push(row);onRecord?.(kind,row);};
    const populations=new Map(stations.map(station=>[station.id,station.population??0]));
    let cachedOrigin=null,weights=null; // At most one origin’s weights retained.
    const router=await createNativeRouter(network,connections);
    try {
    for(const batch of [...batches].sort((a,b)=>(b.originPopulation??populations.get(b.origin)??0)-(a.originPopulation??populations.get(a.origin)??0)||a.origin-b.origin||a.time-b.time)){
        if(!Number.isInteger(batch.count)||batch.count<0||!Number.isFinite(batch.time)||batch.time<0||!Number.isFinite(batch.pricePenalty)||batch.pricePenalty<0)throw new Error("Invalid batch.");
        if(cachedOrigin!==batch.origin){
            cachedOrigin=batch.origin;const origin=stations.find(s=>s.id===batch.origin);weights=new Map();
            for(const station of stations)if(station.id!==batch.origin&&station.population>0&&Number.isFinite(station.population))weights.set(station.id,station.population/(1+distance(origin,station)/30)**1.5);
        }
        totals.requested+=batch.count;station(batch.origin).requested+=batch.count;
        let pending=null,reason="reroute-limit";
        for(let round=0;round<maxRounds;round++){
            totals.searches++;
            const scan=await router.search(batch,searchOptions);
            if(scan.status!=="complete"){reason="search-limit";break;}
            if(pending===null){
                pending=allocateDestinations(stations,batch.origin,batch.count,scan.best,weights);
                if(!pending.length){pending=null;reason="no-route";break;}
                totals.destinationGroups+=pending.length;
                for(const row of pending)record("destinationDemand",{...batch,...row});
            }
            // Fixed seeded shuffling avoids always giving the closest/lowest-ID target seats first.
            for(let i=pending.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[pending[i],pending[j]]=[pending[j],pending[i]];}
            let assigned=0;
            for(const target of pending){
                if(!target.count)continue;
                const label=scan.best.get(target.destination);if(!label)continue;
                const legs=legsFor(label),usesByPool=sectionUses(network,legs),count=Math.min(target.count,remainingCapacity(usesByPool));
                if(!count)continue;
                for(const [pool,uses] of usesByPool){pool.passengers+=count*uses;if(pool.passengers>pool.seats)throw new Error("Daily section capacity exceeded.");}
                target.count-=count;assigned+=count;totals.transported+=count;totals.assignedGroups++;
                station(batch.origin).started+=count;station(target.destination).ended+=count;
                for(const leg of legs.slice(1))station(network.trips[leg.trip].stops[leg.from].sid).transfers+=count;
                record("journeys",{...batch,destination:target.destination,count,arrival:label.time,fare:label.fare,legs:legs.map(leg=>{const trip=network.trips[leg.trip];return {lineID:trip.lineID,tripID:trip.tripID,fromIndex:leg.from,toIndex:leg.to,fromStationID:trip.stops[leg.from].sid,toStationID:trip.stops[leg.to].sid};})});
            }
            pending=pending.filter(row=>row.count>0);
            if(!pending.length)break;
            if(!assigned){reason="no-route";break;}
        }
        const remaining=pending===null?[{destination:null,count:batch.count}]:pending;
        for(const target of remaining){totals.unserved+=target.count;totals[reason==="search-limit"?"searchLimit":reason==="no-route"?"noRoute":"rerouteLimit"]+=target.count;station(batch.origin).unserved+=target.count;record("unserved",{...batch,...target,reason});}
        onProgress?.(totals,batches.length);
    }
    return {totals,stations:[...stationStats.values()],journeys,unserved,destinationDemand};
    } finally { await router.close(); }
}
