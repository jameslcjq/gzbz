const assert = require('node:assert/strict')
const policy = require('./public/travel-policy.js')

assert.equal(policy.travelDays('2026-09-20', '2026-09-22'), 3)
assert.equal(policy.defaultHotelNights('2026-09-20', '2026-09-22'), 2)

let result = policy.calculate({
  startDate: '2026-09-20',
  endDate: '2026-09-22',
  startPlace: '沭阳县桑墟镇',
  endPlace: '宿迁市宿城区',
  hotelNights: 2,
  hotelActual: 700
})
assert.equal(result.scope.code, 'SUQIAN_OUTSIDE')
assert.equal(result.mealDaily, 70)
assert.equal(result.mealTotal, 210)
assert.equal(result.cityTransportDaily, 80)
// R-GZ-20261028-01：实际行程仍为 3 天，学校市内交通费默认仅补往返 2 天。
assert.equal(result.cityTransportTotal, 160)
assert.equal(result.hotelDailyLimit, 360)
assert.equal(result.hotelLimit, 720)
assert.equal(result.hotelOverLimit, false)

result = policy.calculate({
  startDate: '2026-08-10',
  endDate: '2026-08-12',
  startPlace: '沭阳县桑墟镇',
  endPlace: '山东省青岛市市南区',
  hotelNights: 2,
  hotelActual: 920
})
assert.equal(result.scope.code, 'OUTSIDE_JIANGSU')
assert.equal(result.hotelDailyLimit, 450)
assert.equal(result.hotelLimit, 900)
assert.equal(result.hotelOverLimit, true)
assert.equal(result.hotelExcess, 20)

result = policy.calculate({
  startDate: '2026-09-20',
  endDate: '2026-09-20',
  startPlace: '沭阳县桑墟镇',
  endPlace: '沭阳县华冲镇',
  unitVehicleProvided: true,
  officialReception: true
})
assert.equal(result.scope.code, 'COUNTY_OUTSIDE')
assert.equal(result.mealTotal, 0)
assert.equal(result.cityTransportTotal, 0)

result = policy.calculate({
  startDate: '2026-09-20',
  endDate: '2026-09-20',
  startPlace: '沭阳县桑墟镇',
  endPlace: '沭阳县桑墟镇'
})
assert.equal(result.scope.code, 'LOCAL_STATION')
assert.equal(result.mealTotal, 0)
assert.equal(result.cityTransportTotal, 0)

console.log('travel policy tests passed')
