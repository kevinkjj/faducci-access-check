import assert from 'node:assert/strict';
import {loadSnapshot,viewMember} from './snapshot.mjs';
const source={shop:'a'.repeat(64),number:'FD-000000000001',asOf:'2026-01-03',joined:'2025-01-02',
  locale:'en',email:'m***@example.org',drinks:['filter'],flavours:['fruit'],orders:0,hasAddress:false,hasName:false,privateNote:'excluded'};
const snapshot=loadSnapshot(JSON.stringify(source));
const row={number:source.number,shop:source.shop,joined:new Date()};
assert.equal(viewMember(null,snapshot),null);
assert.equal(viewMember(row,null).profile,undefined);
assert.equal(viewMember({...row,shop:null},snapshot).profile,undefined);
assert.equal(viewMember({...row,shop:'b'.repeat(64)},snapshot).profile,undefined);
assert.equal(viewMember({...row,number:'FD-000000000002'},snapshot).profile,undefined);
const member=viewMember(row,snapshot);
assert.equal(member.profile.email,source.email);
assert.equal(member.profile.orders,0);
assert.equal(member.shop,undefined);
assert.equal(member.profile.privateNote,undefined);
assert.equal(loadSnapshot(JSON.stringify({...source,email:'plain@example.org'})),null);
assert.equal(loadSnapshot('{'),null);

const check={number:source.number,email:source.email,joined:source.joined,checked:source.asOf,points:null,tier:null};
const withBenefits=changes=>loadSnapshot(JSON.stringify(source),JSON.stringify({...check,...changes}));
const read=changes=>viewMember(row,withBenefits(changes)).profile.benefits;
assert.deepEqual(read({}),{points:null,tier:null,checked:source.asOf});
assert.equal(read({points:0}).points,0);
assert.deepEqual(read({points:1234,tier:'测试等级',other:'omit'}),{points:1234,tier:'测试等级',checked:source.asOf});
for(const bad of [{email:'n***@example.org'},{number:'FD-000000000003'},{joined:'2026-01-01'},{points:'0'},{tier:''},{points:-1}]){
 assert.equal(read(bad),undefined);
}
assert.equal(viewMember({...row,shop:'b'.repeat(64)},withBenefits({points:90})).profile,undefined);
assert.equal(viewMember({...row,number:'FD-000000000004'},withBenefits({points:90})).profile,undefined);
