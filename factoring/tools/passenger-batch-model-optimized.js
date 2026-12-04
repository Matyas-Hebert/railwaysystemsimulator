import { poolDailyCapacity } from "./passenger-pooled-capacity.js";
import { seededRandom } from "./passenger-day-model.js";

// Temporary sortable objects are discarded after packing. Float64 preserves JS number precision.
export function buildConnections(network) {
    poolDailyCapacity(network);
    const sorted=[],pools=[],poolIDs=new Map(),stationIDs=new Map();
    const station=id=>{if(!stationIDs.has(id))stationIDs.set(id,stationIDs.size);return stationIDs.get(id);};
    network.trips.forEach((trip,tripID)=>{
        for(let index=trip.start;index<trip.end;index++) {
            const departure=trip.offset+trip.stops[index].dep,arrival=trip.offset+trip.stops[index+1].arr;
            if(departure<0||arrival>=network.dayEnd)continue;
            if(arrival<=departure)throw new Error("Batch scan requires positive section travel times.");
            const pool=trip.sections[index];
            if(!poolIDs.has(pool)){poolIDs.set(pool,pools.length);pools.push(pool);}
            station(trip.stops[index].sid);station(trip.stops[index+1].sid);
            sorted.push({trip:tripID,index,departure,arrival});
        }
    });
    sorted.sort((a,b)=>a.departure-b.departure||a.trip-b.trip||a.index-b.index);
    const n=sorted.length;
    const result={length:n,pools,stationIDs,trip:new Uint32Array(n),index:new Uint32Array(n),pool:new Uint32Array(n),from:new Uint32Array(n),to:new Uint32Array(n),departure:new Float64Array(n),arrival:new Float64Array(n),fare:new Float64Array(n),minutes:new Float64Array(n)};
    for(let i=0;i<n;i++){
        const c=sorted[i],trip=network.trips[c.trip];
        result.trip[i]=c.trip;result.index[i]=c.index;result.departure[i]=c.departure;result.arrival[i]=c.arrival;
        result.pool[i]=poolIDs.get(trip.sections[c.index]);result.from[i]=stationIDs.get(trip.stops[c.index].sid);result.to[i]=stationIDs.get(trip.stops[c.index+1].sid);
        result.fare[i]=Number(trip.stops[c.index+1].dist)*trip.rate;
        result.minutes[i]=(c.arrival-c.departure)/60;
    }
    return result;
}
export function searchAllDestinations(network,c,batch,{transferSeconds=180,crowdingPenalty=0.5,maxLabels=2000000}={}) {
    const initial={station:batch.origin,time:batch.time,extra:0,fare:0,previous:null,leg:null};
    const labels=new Array(c.stationIDs.size),best=new Map([[batch.origin,initial]]),aboard=new Array(network.trips.length);
    const origin=c.stationIDs.get(batch.origin);if(origin!==undefined)labels[origin]=[initial];
    let generatedLabels=1,low=0,high=c.length;
    while(low<high){const mid=(low+high)>>1;if(c.departure[mid]<batch.time)low=mid+1;else high=mid;}
    for(let cursor=low;cursor<c.length;cursor++){
        const tripID=c.trip[cursor],index=c.index[cursor],departure=c.departure[cursor],arrival=c.arrival[cursor];
        const pool=c.pools[c.pool[cursor]],used=pool.passengers;
        if(used>=pool.seats){aboard[tripID]=undefined;continue;}
        let choice=aboard[tripID];
        if(choice?.leg.to!==index)choice=null;
        let boarding=false;
        const from=labels[c.from[cursor]];
        if(from)for(let j=0;j<from.length;j++){
            const label=from[j];
            if(label.time+(label.leg?transferSeconds:0)>departure)continue;
            if(!choice||label.extra<choice.extra){choice=label;boarding=true;}
        }
        if(!choice)continue;
        const fare=c.fare[cursor];
        const crowd=c.minutes[cursor]*crowdingPenalty*used/pool.seats;
        const next={station:network.trips[tripID].stops[index+1].sid,time:arrival,extra:choice.extra+fare*batch.pricePenalty+crowd,
            fare:choice.fare+fare,previous:boarding?choice:choice.previous,leg:{trip:tripID,from:boarding?index:choice.leg.from,to:index+1}};
        aboard[tripID]=next;
        const previousBest=best.get(next.station);
        if(!previousBest||(next.time-batch.time)/60+next.extra<(previousBest.time-batch.time)/60+previousBest.extra)best.set(next.station,next);
        const target=c.to[cursor];let at=labels[target];
        let dominated=false;
        if(at)for(let j=0;j<at.length;j++){const label=at[j];if(label.time<=arrival&&label.extra<=next.extra){dominated=true;break;}}
        if(dominated)continue;
        if(++generatedLabels>maxLabels)return {status:"search-limit",best:new Map(),generatedLabels};
        if(!at){at=[];labels[target]=at;}
        let write=0;
        for(let j=0;j<at.length;j++){const label=at[j];if(!(arrival<=label.time&&next.extra<=label.extra))at[write++]=label;}
        at.length=write;at.push(next);
    }
    return {status:"complete",best,generatedLabels};
}
function legsFor(label){const legs=[];while(label?.leg){legs.push(label.leg);label=label.previous;}return legs.reverse();}
// Count repeated use of the same daily section within one itinerary.
function sectionUses(network,legs){const uses=new Map();for(const leg of legs){const trip=network.trips[leg.trip];for(let i=leg.from;i<leg.to;i++){const pool=trip.sections[i];uses.set(pool,(uses.get(pool)??0)+1);}}return uses;}
function remainingCapacity(usesByPool){let capacity=Infinity;for(const [pool,uses] of usesByPool)capacity=Math.min(capacity,Math.floor((pool.seats-pool.passengers)/uses));return capacity;}

function distance(a,b){const rad=x=>x*Math.PI/180;const h=Math.sin(rad(b.lat-a.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lon-a.lon)/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
export function allocateDestinations(stations,originID,count,reachable,weights=null){
    const origin=stations.find(station=>station.id===originID);
    const candidates=stations.filter(station=>station.id!==originID&&station.population>0&&Number.isFinite(station.population)&&reachable.has(station.id))
        .map(station=>({destination:station.id,weight:weights?weights.get(station.id):station.population/(1+distance(origin,station)/30)**1.5}));
    const total=candidates.reduce((sum,row)=>sum+row.weight,0);
    if(!total)return [];
    let assigned=0;
    for(const row of candidates){const exact=count*row.weight/total;row.count=Math.floor(exact);row.remainder=exact-row.count;assigned+=row.count;}
    candidates.sort((a,b)=>b.remainder-a.remainder||a.destination-b.destination);
    for(let i=0;i<count-assigned;i++)candidates[i].count++;
    return candidates.filter(row=>row.count>0).map(({destination,count})=>({destination,count}));
}
export function generateOriginBatches(stations,{seed=1,populationFraction=0.25,stationLimit=20,timesPerStation=3,multipleTimesFor=100,startHour=5,endHour=21,servedStationIDs=null}={}){
    if(!Number.isFinite(multipleTimesFor)||multipleTimesFor<0||multipleTimesFor>100)throw new Error("multipleTimesFor must be between 0 and 100.");
    const random=seededRandom(seed),eligible=stations.filter(s=>Number.isFinite(s.population)&&s.population>0&&(!servedStationIDs||servedStationIDs.has(s.id)));
    const ranked=[...eligible].sort((a,b)=>b.population-a.population||a.id-b.id);
    const individualCount=stationLimit>0?Math.min(stationLimit,ranked.length):ranked.length;
    const originGroups=ranked.slice(0,individualCount).map(station=>({origin:station.id,population:station.population,members:[station.id],grouped:false}));
    const remaining=new Map(ranked.slice(individualCount).map(station=>[station.id,station]));
    for(const station of remaining.values())if(!Number.isFinite(station.lat)||!Number.isFinite(station.lon))throw new Error(`Missing coordinates for grouped station ${station.id}.`);
    let groupCount=0;
    // Ranked order chooses the most populous unassigned representative each time.
    for(const station of ranked.slice(individualCount)){
        if(!remaining.has(station.id))continue;
        remaining.delete(station.id);
        const nearest=[...remaining.values()].map(candidate=>({station:candidate,distance:distance(station,candidate)}))
            .sort((a,b)=>a.distance-b.distance||a.station.id-b.station.id).slice(0,9);
        const members=[station,...nearest.map(entry=>entry.station)];
        for(const member of members)remaining.delete(member.id);
        originGroups.push({origin:station.id,population:members.reduce((sum,member)=>sum+member.population,0),members:members.map(member=>member.id),grouped:true});
        groupCount++;
    }
    originGroups.sort((a,b)=>b.population-a.population||a.origin-b.origin);
    const multipleCount=Math.ceil(originGroups.length*multipleTimesFor/100);
    const demands=[];
    for(const [originIndex,origin] of originGroups.entries()){const total=Math.round(origin.population*populationFraction);
        // Equal probability across equal logarithmic ranges; shared by all batches from this station.
        const pricePenalty=0.02*Math.pow(1/0.02,random());
        const samples=originIndex<multipleCount?timesPerStation:1;
        for(let t=0;t<samples;t++){
            const count=Math.floor(total/samples)+(t<total%samples?1:0);if(!count)continue;
            const u=(t+random())/samples,time=Math.round((startHour+(endHour-startHour)*(1-Math.sqrt(1-u)))*3600);
            demands.push({origin:origin.origin,originPopulation:origin.population,time,count,pricePenalty});
        }
    }
    return {demands,originGroups,individualCount,groupCount,originCount:originGroups.length,eligibleCount:eligible.length};
}
export function assignOriginBatches(network,batches,{stations,seed=1,maxRounds=30,onProgress,retainDetails=true,onRecord,...searchOptions}={}){
    const connections=buildConnections(network),random=seededRandom(seed),stationStats=new Map();
    const station=id=>{if(!stationStats.has(id))stationStats.set(id,{id,requested:0,started:0,ended:0,transfers:0,unserved:0});return stationStats.get(id);};
    const totals={requested:0,transported:0,unserved:0,noRoute:0,searchLimit:0,rerouteLimit:0,assignedGroups:0,searches:0,destinationGroups:0};
    if (!retainDetails && typeof onRecord !== "function") throw new Error("An onRecord sink is required when retainDetails is false.");
    const journeys=[],unserved=[],destinationDemand=[];
    const detailArrays={journeys,unserved,destinationDemand};
    const record=(kind,row)=>{if(retainDetails)detailArrays[kind].push(row);onRecord?.(kind,row);};
    const populations=new Map(stations.map(station=>[station.id,station.population??0]));
    let cachedOrigin=null,weights=null; // At most one origin’s weights retained.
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
            const scan=searchAllDestinations(network,connections,batch,searchOptions);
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
}
