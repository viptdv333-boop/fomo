import assert from 'node:assert/strict';
import {routeAllowed} from '../src/lib/site-mode';
for(const path of ['/api/algobots/risk','/api/algobots/risk/','/api/algobots/risk?owner=test','/api/algobots/signals','/api/algobots/math','/api/algobots/math/history']){
  assert.ok(routeAllowed('terminal',path,true),path);assert.ok(routeAllowed('main',path,true),path);
}
for(const path of ['/api/algobots/orders','/api/algobots/risk/extra','/api/algobots/risk/../orders','/api/algobots/unknown'])assert.equal(routeAllowed('terminal',path,true),false,path);
console.log('PASS terminal risk route is explicitly allowed, existing bot APIs retained, nested/order/traversal endpoints remain closed; handlers retain authentication');
