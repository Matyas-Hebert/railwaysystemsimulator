import test from "node:test";
import assert from "node:assert/strict";
import {createCompanySummary} from "../passenger-company-summary.js";
test("company journeys deduplicate transfers and passenger-km cover every section",()=>{
 const network={trips:[{lineID:0,company:"A"},{lineID:2,company:"A"},{lineID:4,company:"B"}],sectionPools:new Map([[0,[{passengers:3,distance:10}]],[2,[{passengers:3,distance:5}]],[4,[{passengers:3,distance:20}]]])};
 const summary=createCompanySummary(network);
 summary.record("journeys",{count:3,legs:[{lineID:0},{lineID:2},{lineID:4},{lineID:0}]});
 summary.record("unserved",{count:10});
 const financial=[{company:"A",dailyRevenue:10,dailyOperatingCost:4},{company:"B",dailyRevenue:20,dailyOperatingCost:null}];
 const [a,b]=summary.finish(financial);
 assert.equal(a.passengerJourneys,3);assert.equal(a.boardings,9);assert.equal(a.passengerKm,45);assert.equal(a.dailyProfit,6);
 assert.equal(b.passengerJourneys,3);assert.equal(b.passengerKm,60);assert.equal(b.dailyProfit,null);
 assert.deepEqual(summary.finish(financial),[a,b]);
});
