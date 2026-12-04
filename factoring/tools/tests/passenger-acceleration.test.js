import test from "node:test";
import assert from "node:assert/strict";
import {repriceLine} from "../passenger-profitability.js";
test("acceleration shares use distance and total cost including starts",()=>{
 const row={lineID:1,type:"R",modeledTrips:2,dailyRevenue:1000,costBasis:{acceleratingKm:20,runningKm:80,capacityAcceleratingKm:2000,capacityRunningKm:8000}};
 const config={locomotiveFactor:.6,carriageFactor:.4,seatsPerCarriage:50,trainTypes:{R:{startupPrice:10,accelerationPricePerKm:4,runningPricePerKm:1}}};
 const result=repriceLine(row,config);
 assert.equal(result.accelerationDistanceShare,.2);
 assert.equal(result.dailyAccelerationCost,112);
 assert.equal(result.dailyOperatingCost,244);
 assert.equal(result.accelerationCostShare,112/244);
 const missing=repriceLine(result,{...config,trainTypes:{}});
 assert.equal(missing.dailyAccelerationCost,null);assert.equal(missing.accelerationCostShare,null);
 assert.equal(missing.accelerationDistanceShare,.2);
});
