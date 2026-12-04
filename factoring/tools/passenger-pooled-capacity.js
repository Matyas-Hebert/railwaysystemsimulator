export function buildPooledNetwork(timetable,lineTypes,pricing,{dayEnd=86400}={}) {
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
                };
            const id=trips.length;trips.push(trip);

        }
    }
    return poolDailyCapacity({trips,dayEnd});
}

export function poolDailyCapacity(network) {
    if(network.sectionPools)return network;
    const sectionPools=new Map();
    for(const trip of network.trips){
        let pools=sectionPools.get(trip.lineID);
        if(!pools){pools=[];sectionPools.set(trip.lineID,pools);}
        trip.sections=pools;
        for(let i=trip.start;i<trip.end;i++){
            if(trip.offset+trip.stops[i].dep<0||trip.offset+trip.stops[i+1].arr>=network.dayEnd)continue;
            pools[i]??={lineID:trip.lineID,fromIndex:i,toIndex:i+1,fromStationID:trip.stops[i].sid,toStationID:trip.stops[i+1].sid,distance:trip.stops[i+1].dist,trips:0,seats:0,passengers:0};
            pools[i].trips++;pools[i].seats+=trip.capacity;
        }
        delete trip.occupancy;delete trip.boarded;
    }
    network.sectionPools=sectionPools;return network;
}
export function aggregatePooledOccupancy(network){
    const sections=[];let passengerKm=0,seatKm=0,maxSectionOccupancy=0;
    for(const pools of network.sectionPools.values())for(const pool of pools){
        if(!pool)continue;
        const averageOccupancy=pool.passengers/pool.seats;
        passengerKm+=pool.passengers*pool.distance;seatKm+=pool.seats*pool.distance;
        maxSectionOccupancy=Math.max(maxSectionOccupancy,averageOccupancy);
        const {distance,...row}=pool;
        sections.push({...row,averagePassengers:pool.passengers/pool.trips,averageOccupancy,peakOccupancy:null});
    }
    return {sections,passengerKm,seatKm,overallOccupancy:seatKm?passengerKm/seatKm:0,maxSectionOccupancy};
}
