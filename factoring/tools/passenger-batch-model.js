import { poolDailyCapacity } from "./passenger-pooled-capacity.js";
import { seededRandom } from "./passenger-day-model.js";

export function buildConnections(network) {
    poolDailyCapacity(network);
    const connections=[];
    network.trips.forEach((trip,tripID)=>{
        for(let index=trip.start;index<trip.end;index++) {
            const departure=trip.offset+trip.stops[index].dep;
            const arrival=trip.offset+trip.stops[index+1].arr;
            if(departure<0||arrival>=network.dayEnd)continue;
            if(arrival<=departure)throw new Error("Batch scan requires positive section travel times.");
            connections.push({trip:tripID,index,departure,arrival});
        }
    });
    connections.sort((a,b)=>a.departure-b.departure||a.trip-b.trip||a.index-b.index);
    return connections;
}
// Time-ordered connection scan. Keep Pareto arrival/extra-cost labels at stations
// and the cheapest extra-cost continuation aboard each individual departure.
export function searchAllDestinations(network,connections,batch,{transferSeconds=180,crowdingPenalty=0.5,maxLabels=2000000}={}) {
    const initial={station:batch.origin,time:batch.time,extra:0,fare:0,previous:null,leg:null};
    const labels=new Map([[batch.origin,[initial]]]),best=new Map([[batch.origin,initial]]),aboard=new Map();
    let generatedLabels=1;
    let low=0,high=connections.length;
    while(low<high){const mid=(low+high)>>1;if(connections[mid].departure<batch.time)low=mid+1;else high=mid;}
    for(let cursor=low;cursor<connections.length;cursor++){
        const connection=connections[cursor];
        const {trip:tripID,index,departure,arrival}=connection;
        const trip=network.trips[tripID];
        const pool=trip.sections[index];
        const used=pool.passengers;
        if(used>=pool.seats){aboard.delete(tripID);continue;}
        let choice=aboard.get(tripID);
        if(choice?.leg.to!==index)choice=null;
        for(const label of labels.get(trip.stops[index].sid)??[]){
            if(label.time+(label.leg?transferSeconds:0)>departure)continue;
            if(!choice||label.extra<choice.extra){
                choice={...label,previous:label,leg:{trip:tripID,from:index,to:index}};
            }
        }
        if(!choice)continue;
        const fare=Number(trip.stops[index+1].dist)*trip.rate;
        const crowd=(arrival-departure)/60*crowdingPenalty*used/pool.seats;
        const next={station:trip.stops[index+1].sid,time:arrival,extra:choice.extra+fare*batch.pricePenalty+crowd,
            fare:choice.fare+fare,previous:choice.previous,leg:{...choice.leg,to:index+1}};
        aboard.set(tripID,next);
        const previousBest=best.get(next.station);
        const score=label=>(label.time-batch.time)/60+label.extra;
        if(!previousBest||score(next)<score(previousBest))best.set(next.station,next);
        const at=labels.get(next.station)??[];
        if(at.some(label=>label.time<=arrival&&label.extra<=next.extra))continue;
        if(++generatedLabels>maxLabels)return {status:"search-limit",best:new Map(),generatedLabels};
        labels.set(next.station,[...at.filter(label=>!(arrival<=label.time&&next.extra<=label.extra)),next]);
    }
    return {status:"complete",best,generatedLabels};
}
function legsFor(label){const legs=[];while(label?.leg){legs.push(label.leg);label=label.previous;}return legs.reverse();}
// Count repeated use of the same daily section within one itinerary.
function sectionUses(network,legs){const uses=new Map();for(const leg of legs){const trip=network.trips[leg.trip];for(let i=leg.from;i<leg.to;i++){const pool=trip.sections[i];uses.set(pool,(uses.get(pool)??0)+1);}}return uses;}
function remainingCapacity(network,legs){let capacity=Infinity;for(const [pool,uses] of sectionUses(network,legs))capacity=Math.min(capacity,Math.floor((pool.seats-pool.passengers)/uses));return capacity;}

function distance(a,b){const rad=x=>x*Math.PI/180;const h=Math.sin(rad(b.lat-a.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lon-a.lon)/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
export function allocateDestinations(stations,originID,count,reachable){
    const origin=stations.find(station=>station.id===originID);
    const candidates=stations.filter(station=>station.id!==originID&&station.population>0&&Number.isFinite(station.population)&&reachable.has(station.id))
        .map(station=>({destination:station.id,weight:station.population/(1+distance(origin,station)/30)**1.5}));
    const total=candidates.reduce((sum,row)=>sum+row.weight,0);
    if(!total)return [];
    let assigned=0;
    for(const row of candidates){const exact=count*row.weight/total;row.count=Math.floor(exact);row.remainder=exact-row.count;assigned+=row.count;}
    candidates.sort((a,b)=>b.remainder-a.remainder||a.destination-b.destination);
    for(let i=0;i<count-assigned;i++)candidates[i].count++;
    return candidates.filter(row=>row.count>0).map(({destination,count})=>({destination,count}));
}
export function generateOriginBatches(stations,{seed=1,populationFraction=0.25,stationLimit=20,timesPerStation=3,startHour=5,endHour=21,servedStationIDs=null}={}){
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
    const demands=[];
    for(const origin of originGroups){const total=Math.round(origin.population*populationFraction);
        // Equal probability across equal logarithmic ranges; shared by all batches from this station.
        const pricePenalty=0.02*Math.pow(1/0.02,random());
        for(let t=0;t<timesPerStation;t++){
            const count=Math.floor(total/timesPerStation)+(t<total%timesPerStation?1:0);if(!count)continue;
            const u=(t+random())/timesPerStation,time=Math.round((startHour+(endHour-startHour)*(1-Math.sqrt(1-u)))*3600);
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
    for(const batch of [...batches].sort((a,b)=>(b.originPopulation??populations.get(b.origin)??0)-(a.originPopulation??populations.get(a.origin)??0)||a.origin-b.origin||a.time-b.time)){
        if(!Number.isInteger(batch.count)||batch.count<0||!Number.isFinite(batch.time)||batch.time<0||!Number.isFinite(batch.pricePenalty)||batch.pricePenalty<0)throw new Error("Invalid batch.");
        totals.requested+=batch.count;station(batch.origin).requested+=batch.count;
        let pending=null,reason="reroute-limit";
        for(let round=0;round<maxRounds;round++){
            totals.searches++;
            const scan=searchAllDestinations(network,connections,batch,searchOptions);
            if(scan.status!=="complete"){reason="search-limit";break;}
            if(pending===null){
                pending=allocateDestinations(stations,batch.origin,batch.count,scan.best);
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
                const legs=legsFor(label),count=Math.min(target.count,remainingCapacity(network,legs));
                if(!count)continue;
                for(const [pool,uses] of sectionUses(network,legs)){pool.passengers+=count*uses;if(pool.passengers>pool.seats)throw new Error("Daily section capacity exceeded.");}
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
