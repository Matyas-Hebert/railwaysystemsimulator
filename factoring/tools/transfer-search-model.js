export function mergeSystems(systems) {
    const merged = new Map();
    systems.forEach((system, index) => {
        const key = system.name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("cs");
        if (!merged.has(key)) merged.set(key, { name: system.name, ids: [], stationIDs: [] });
        const result = merged.get(key);
        result.ids.push(system.id ?? index);
        result.stationIDs.push(...system.stationIDs);
    });
    return [...merged.values()].map(system => ({ ...system, stationIDs: [...new Set(system.stationIDs)] }));
}
class Heap {
    items = [];
    less(a,b) { return a.cost < b.cost || a.cost === b.cost && a.boards < b.boards; }
    push(value) {
        let i=this.items.length;this.items.push(value);
        while(i>0){const p=(i-1)>>1;if(!this.less(value,this.items[p]))break;this.items[i]=this.items[p];i=p;}this.items[i]=value;
    }
    pop() {
        const first=this.items[0],last=this.items.pop();
        if(this.items.length){let i=0;while(i*2+1<this.items.length){let c=i*2+1;if(c+1<this.items.length&&this.less(this.items[c+1],this.items[c]))c++;if(!this.less(this.items[c],last))break;this.items[i]=this.items[c];i=c;}this.items[i]=last;}return first;
    }
}
export function searchTransfers(timetable, lineTypes, sourceIDs, excludedCompanies, psWeight) {
    if(!Number.isFinite(psWeight)||psWeight<0)throw new Error("Hodnota přestupu na Ps musí být nezáporné číslo.");
    const source = new Set(sourceIDs);
    const excluded = new Set(excludedCompanies);
    const stationNodes = new Map();
    const nodes = timetable.stations.map((station,index)=>{stationNodes.set(station.id,index);return {stationID:station.id,boards:[]};});
    for(const line of timetable.lines){
        if(excluded.has(line.company)||line.trips===0||!line.stops?.length)continue;
        const start=nodes.length;
        for(let index=0;index<line.stops.length;index++) {
            const stationNode=stationNodes.get(line.stops[index].sid);
            if(stationNode===undefined)throw new Error(`Neznámá stanice na lince ${line.id}.`);
            const id=nodes.length;
            nodes.push({line,index,stationNode,next:index+1<line.stops.length?start+index+1:null});
            if(index+1<line.stops.length)nodes[stationNode].boards.push(id);
        }
    }
    const distances=new Float64Array(nodes.length).fill(Infinity);
    const boards=new Float64Array(nodes.length).fill(Infinity);
    const previous=new Int32Array(nodes.length).fill(-1);
    const queue=new Heap();
    for(const sid of source){const node=stationNodes.get(sid);if(node===undefined)continue;distances[node]=0;boards[node]=0;queue.push({id:node,cost:0,boards:0});}
    const relax=(from,to,extra,boarding)=>{
        const cost=distances[from]+extra,count=boards[from]+boarding;
        if(cost<distances[to]-1e-9 || Math.abs(cost-distances[to])<1e-9&&count<boards[to]){
            distances[to]=cost;boards[to]=count;previous[to]=from;queue.push({id:to,cost,boards:count});
        }
    };
    while(queue.items.length){
        const current=queue.pop(),id=current.id,node=nodes[id];
        if(current.cost!==distances[id]||current.boards!==boards[id])continue;
        if(node.line){relax(id,node.stationNode,0,0);if(node.next!==null)relax(id,node.next,0,0);}
        else for(const target of node.boards){
            const line=nodes[target].line;
            const weight=source.has(node.stationID)?0:(lineTypes[line.type]?.code.toUpperCase()==="PS"?psWeight:1);
            relax(id,target,weight,1);
        }
    }
    function routeTo(stationID){
        let node=stationNodes.get(stationID);if(node===undefined||!Number.isFinite(distances[node]))return null;
        const path=[];while(node!==-1){path.push(node);node=previous[node];}path.reverse();
        const legs=[];let leg=null;
        for(let i=1;i<path.length;i++){
            const a=nodes[path[i-1]],b=nodes[path[i]];
            if(!a.line&&b.line)leg={lineID:b.line.id,fromStationID:a.stationID,fromIndex:b.index};
            if(a.line&&!b.line&&leg){legs.push({...leg,toStationID:b.stationID,toIndex:a.index});leg=null;}
        }
        return legs;
    }
    return {cost:stationID=>distances[stationNodes.get(stationID)]??Infinity,
        boardingCount:stationID=>boards[stationNodes.get(stationID)]??Infinity,routeTo};
}
export function distanceKm(a,b){
    const rad=x=>x*Math.PI/180;
    const h=Math.sin(rad(b.lat-a.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lon-a.lon)/2)**2;
    return 6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
export function rankDestinations(timetable, systems, lineTypes, options){
    const {sourceIDs,excludedCompanies,psWeight,targetType}=options;
    const stations=new Map(timetable.stations.map(station=>[station.id,station]));
    const sourceSet=new Set(sourceIDs);
    const starts=sourceIDs.map(id=>stations.get(id)).filter(Boolean);
    if(!starts.length)throw new Error("Výchozí místo nemá žádné stanice.");
    const search=searchTransfers(timetable,lineTypes,sourceIDs,excludedCompanies,psWeight);
    const destinations=targetType==="system"?systems.map(system=>({...system}))
        :timetable.stations.map(station=>({name:station.name,stationIDs:[station.id],ids:[station.id]}));
    const ranked=[];
    for(const destination of destinations){
        if(destination.stationIDs.some(id=>sourceSet.has(id)))continue;
        const reachable=destination.stationIDs.filter(id=>Number.isFinite(search.cost(id)));
        if(!reachable.length)continue;
        reachable.sort((a,b)=>search.cost(a)-search.cost(b)||search.boardingCount(a)-search.boardingCount(b)||a-b);
        const arrival=reachable[0];
        let distance=Infinity;
        for(const id of reachable)for(const start of starts)distance=Math.min(distance,distanceKm(start,stations.get(id)));
        ranked.push({...destination,arrivalStationID:arrival,cost:search.cost(arrival),distance});
    }
    ranked.sort((a,b)=>Math.abs(b.cost-a.cost)>1e-9?b.cost-a.cost:a.distance-b.distance||a.name.localeCompare(b.name,"cs"));
    return {reachableCount:ranked.length,results:ranked.slice(0,20).map(result=>({...result,legs:search.routeTo(result.arrivalStationID)}))};
}
