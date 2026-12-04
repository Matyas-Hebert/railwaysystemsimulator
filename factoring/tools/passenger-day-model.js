export function seededRandom(seed=1) {
    let state=seed>>>0;
    return ()=>{state+=0x6D2B79F5;let t=state;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
}
class Heap {
    items=[];
    push(item){let i=this.items.length;this.items.push(item);while(i){const p=(i-1)>>1;if(this.items[p].score<=item.score)break;this.items[i]=this.items[p];i=p;}this.items[i]=item;}
    pop(){const first=this.items[0],last=this.items.pop();if(this.items.length){let i=0;while(i*2+1<this.items.length){let c=i*2+1;if(c+1<this.items.length&&this.items[c+1].score<this.items[c].score)c++;if(this.items[c].score>=last.score)break;this.items[i]=this.items[c];i=c;}this.items[i]=last;}return first;}
}
export function buildDayNetwork(timetable,lineTypes,pricing,{dayEnd=86400}={}) {
    const departures=new Map(timetable.stations.map(s=>[s.id,[]]));
    const trips=[];
    for(const line of timetable.lines){
        const type=lineTypes[line.type];const capacity=Number(line.trainCapacity??type?.trainCapacity);
        if(!Number.isInteger(capacity)||capacity<=0)throw new Error(`Invalid trainCapacity for ${type?.code}.`);
        const company=pricing.companies?.[line.company]??{};
        const fare={...pricing.default,...pricing.train_types?.[line.type],...company,...company.train_types?.[type.code]};
        const rate=Number(fare.price_per_km??0);
        if(!Number.isFinite(rate)||rate<0)throw new Error(`Invalid fare for line ${line.id}.`);
        for(let tripID=0;tripID<line.trips;tripID++){
            const route=line.possibleRoutes?.[line.routes?.[tripID]]??[0,line.stops.length-1];
            const [start,end]=route;
            if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>=line.stops.length||start>=end)continue;
            const offset=line.starttime+tripID*line.interval;
            if(offset+line.stops[start].dep>=dayEnd||offset+line.stops[end].arr<0)continue;
            const trip={lineID:line.id,tripID,company:line.company,type:line.type,number:line.number,capacity,rate,start,end,offset,stops:line.stops,
                occupancy:new Uint32Array(end-start),boarded:0};
            const id=trips.length;trips.push(trip);
            for(let i=start;i<end;i++){
                const time=offset+line.stops[i].dep;
                if(time>=0&&time<dayEnd)departures.get(line.stops[i].sid)?.push({trip:id,index:i,time});
            }
        }
    }
    for(const list of departures.values())list.sort((a,b)=>a.time-b.time||a.trip-b.trip);
    return {trips,departures,dayEnd};
}
function lowerBound(list,time){let low=0,high=list.length;while(low<high){const mid=(low+high)>>1;if(list[mid].time<time)low=mid+1;else high=mid;}return low;}
// Pareto labels preserve a later but cheaper arrival as well as an earlier one.
export function findPassengerRoute(network,request,{transferSeconds=180,maxLabels=20000,maxEdges=500000,crowdingPenalty=0.5}={}) {
    const {origin,destination,time,pricePenalty=0.005}=request;
    if(origin===destination)return {status:"found",legs:[],capacity:Infinity,arrival:time,fare:0};
    const heap=new Heap(),labels=new Map();let created=0,edges=0;
    const initial={station:origin,time,score:0,extra:0,fare:0,previous:null,leg:null,dead:false};
    labels.set(origin,[initial]);heap.push(initial);
    while(heap.items.length){
        const current=heap.pop();if(current.dead)continue;
        if(current.station===destination){const legs=[];let cursor=current;while(cursor.leg){legs.push(cursor.leg);cursor=cursor.previous;}legs.reverse();let capacity=Infinity;for(const leg of legs){const trip=network.trips[leg.trip];for(let i=leg.from;i<leg.to;i++)capacity=Math.min(capacity,trip.capacity-trip.occupancy[i-trip.start]);}return {status:"found",legs,capacity,arrival:current.time,fare:current.fare};}
        const list=network.departures.get(current.station)??[];
        const ready=current.time+(current.leg?transferSeconds:0);
        for(let d=lowerBound(list,ready);d<list.length;d++){
            const departure=list[d],trip=network.trips[departure.trip];let fare=0,crowd=0;
            for(let i=departure.index;i<trip.end;i++){
                if(++edges>maxEdges)return {status:"search-limit"};
                const used=trip.occupancy[i-trip.start];if(used>=trip.capacity)break;
                const next=trip.stops[i+1],arrival=trip.offset+next.arr;
                if(arrival>=network.dayEnd)break;
                fare+=Number(next.dist)*trip.rate;
                crowd+=Math.max(0,next.arr-trip.stops[i].dep)/60*crowdingPenalty*(used/trip.capacity);
                const extra=current.extra+fare*pricePenalty+crowd;
                const score=(arrival-time)/60+extra;
                const station=next.sid;
                const atStation=labels.get(station)??[];
                if(atStation.some(label=>!label.dead&&label.time<=arrival&&label.extra<=extra))continue;
                if(++created>maxLabels)return {status:"search-limit"};
                for(const label of atStation)if(arrival<=label.time&&extra<=label.extra)label.dead=true;
                const label={station,time:arrival,score,extra,fare:current.fare+fare,previous:current,
                    leg:{trip:departure.trip,from:departure.index,to:i+1},dead:false};
                atStation.push(label);labels.set(station,atStation);heap.push(label);
            }
        }
    }
    return {status:"no-route"};
}
export function assignPassengerDemand(network,demands,options={}) {
    const stationStats=new Map();
    const station=id=>{if(!stationStats.has(id))stationStats.set(id,{id,requested:0,started:0,ended:0,transfers:0,unserved:0});return stationStats.get(id);};
    const totals={requested:0,transported:0,unserved:0,noRoute:0,searchLimit:0,rerouteLimit:0,assignedGroups:0,searches:0};
    const journeys=[],unserved=[];const maxReroutes=options.maxReroutes??100;
    const sorted=[...demands].sort((a,b)=>a.time-b.time);
    for(const demand of sorted){
        if(!Number.isInteger(demand.count)||demand.count<0||!Number.isFinite(demand.time)||demand.time<0||!Number.isFinite(demand.pricePenalty)||demand.pricePenalty<0)throw new Error("Invalid passenger demand.");
        totals.requested+=demand.count;station(demand.origin).requested+=demand.count;
        let remaining=demand.count,attempts=0,reason=null;
        while(remaining>0){
            if(attempts++>=maxReroutes){totals.rerouteLimit+=remaining;reason="reroute-limit";break;}
            totals.searches++;const route=findPassengerRoute(network,demand,options);
            if(route.status!=="found"){totals[route.status==="search-limit"?"searchLimit":"noRoute"]+=remaining;reason=route.status;break;}
            const count=Math.min(remaining,route.capacity);
            if(count<=0)throw new Error("Route has no available capacity.");
            for(const leg of route.legs){const trip=network.trips[leg.trip];trip.boarded+=count;for(let i=leg.from;i<leg.to;i++){trip.occupancy[i-trip.start]+=count;if(trip.occupancy[i-trip.start]>trip.capacity)throw new Error("Capacity exceeded.");}}
            station(demand.origin).started+=count;station(demand.destination).ended+=count;
            for(let i=1;i<route.legs.length;i++){const leg=route.legs[i],trip=network.trips[leg.trip];station(trip.stops[leg.from].sid).transfers+=count;}
            totals.transported+=count;totals.assignedGroups++;remaining-=count;
            journeys.push({...demand,count,arrival:route.arrival,fare:route.fare,legs:route.legs.map(leg=>{const trip=network.trips[leg.trip];return {lineID:trip.lineID,tripID:trip.tripID,fromIndex:leg.from,toIndex:leg.to,fromStationID:trip.stops[leg.from].sid,toStationID:trip.stops[leg.to].sid};})});
        }
        totals.unserved+=remaining;station(demand.origin).unserved+=remaining;
        if(remaining)unserved.push({...demand,count:remaining,reason});
        options.onProgress?.(totals,sorted.length);
    }
    return {totals,stations:[...stationStats.values()],journeys,unserved};
}
function km(a,b){const r=x=>x*Math.PI/180;const h=Math.sin(r(b.lat-a.lat)/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(r(b.lon-a.lon)/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,h)));}
export function generatePassengerDemand(stations,{seed=1,populationFraction=0.25,stationLimit=20,timesPerStation=3,destinationsPerTime=4,startHour=5,endHour=21}={}){
    const random=seededRandom(seed);
    const eligible=stations.filter(station=>Number.isFinite(station.population)&&station.population>0);
    const origins=[...eligible];for(let i=origins.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[origins[i],origins[j]]=[origins[j],origins[i]];}
    if(stationLimit>0)origins.splice(stationLimit);
    const demands=[];
    for(const origin of origins){
        const destinations=eligible.filter(station=>station.id!==origin.id);
        if(!destinations.length)continue;
        let sum=0;const weights=destinations.map(station=>{sum+=station.population/(1+km(origin,station)/30)**1.5;return sum;});
        const choose=()=>{const value=random()*sum;let lo=0,hi=weights.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(weights[mid]<value)lo=mid+1;else hi=mid;}return destinations[lo].id;};
        const total=Math.round(origin.population*populationFraction),batches=timesPerStation*destinationsPerTime;
        for(let t=0;t<timesPerStation;t++){
            // Inverse CDF of a declining triangular density; stratification spans the day.
            const u=(t+random())/timesPerStation;
            const time=Math.round((startHour+(endHour-startHour)*(1-Math.sqrt(1-u)))*3600);
            for(let d=0;d<destinationsPerTime;d++){
                const index=t*destinationsPerTime+d,count=Math.floor(total/batches)+(index<total%batches?1:0);
                if(!count)continue;
                let penalty;do{penalty=0.005+0.001*Math.sqrt(-2*Math.log(Math.max(random(),1e-12)))*Math.cos(2*Math.PI*random());}while(penalty<0);
                demands.push({origin:origin.id,destination:choose(),time,count,pricePenalty:penalty});
            }
        }
    }
    return {demands,originCount:origins.length,eligibleCount:eligible.length};
}
export function aggregateOccupancy(network){
    const sections=new Map();let passengerKm=0,seatKm=0,peak=0;
    for(const trip of network.trips)for(let i=trip.start;i<trip.end;i++){
        // Do not include segments wholly outside the modeled calendar day.
        if(trip.offset+trip.stops[i].dep<0||trip.offset+trip.stops[i+1].arr>=network.dayEnd)continue;
        const used=trip.occupancy[i-trip.start],distance=trip.stops[i+1].dist,key=`${trip.lineID}:${i}`;
        if(!sections.has(key))sections.set(key,{lineID:trip.lineID,fromIndex:i,toIndex:i+1,fromStationID:trip.stops[i].sid,toStationID:trip.stops[i+1].sid,trips:0,passengers:0,seats:0,peakOccupancy:0});
        const row=sections.get(key);row.trips++;row.passengers+=used;row.seats+=trip.capacity;row.peakOccupancy=Math.max(row.peakOccupancy,used/trip.capacity);
        passengerKm+=used*distance;seatKm+=trip.capacity*distance;peak=Math.max(peak,used/trip.capacity);
    }
    return {passengerKm,seatKm,overallOccupancy:seatKm?passengerKm/seatKm:0,peakOccupancy:peak,sections:[...sections.values()].map(row=>({...row,averagePassengers:row.passengers/row.trips,averageOccupancy:row.passengers/row.seats}))};
}
