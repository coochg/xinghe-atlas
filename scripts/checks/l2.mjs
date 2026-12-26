// 离线验证地月场景的同点选择。跳过画布绘制和镜头动画，保留 Three.js 投影和拾取。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Group, Object3D, PerspectiveCamera } from 'three';

globalThis.matchMedia = () => ({matches:true});
const noop = () => {};
const brush = {
  createRadialGradient:()=>({addColorStop:noop}), fillRect:noop, translate:noop, rotate:noop,
  beginPath:noop, roundRect:noop, stroke:noop, fill:noop, arc:noop, setLineDash:noop,
};
globalThis.document = {createElement:()=>({getContext:()=>brush})};
const { SpaceScene } = await import('../../src/scene.js');
const data = JSON.parse(fs.readFileSync('dist/data/spacecraft.json'));
const pair = ['spektr-rg','change-6'];
for (const [width,height] of [[360,624],[1600,782]]) {
  Object.assign(globalThis,{innerWidth:width,innerHeight:height});
  const camera = new PerspectiveCamera(50,width/height,.01,20000);
  const scene = Object.assign(Object.create(SpaceScene.prototype), {
    data, camera, view:'earth', earthSys:new Group(), probeObjs:new Map(), bodyObjs:[],
    selRing:new Object3D(), reduceMotion:true,
    addLabel(parent,text) {
      const label=new Object3D();
      label.element={text, classList:{toggle(name,on){ if(name==='sel') label.selected=on; }}};
      parent.add(label);
      return label;
    },
    flyTo(target,dist) {
      camera.position.set(.3,.6,.7).setLength(dist).add(target);
      camera.lookAt(target);
      camera.updateMatrixWorld();
    },
  });
  scene.buildEarthSystem();
  scene.earthSys.updateMatrixWorld();
  const probes=pair.map(id=>scene.probeObjs.get(id));
  const anchor=probes[0].earth.position.clone();
  const l2=scene.bodyObjs.find(b=>b.id==='sel2');
  assert.ok(l2.obj.children.some(label=>label.element?.text==='<b>日地 L2</b><span>5</span>'));
  scene.flyTo(anchor,75);
  for (const id of [null,...pair,pair[0]]) {
    scene.select(id);
    for(let i=0;i<90;i++)scene.sizeMarkers(i/60);
    const offsets=probes.map(({earth,earthLabel,mission})=>{
      assert.ok(earth.position.equals(anchor),'不能改变三维位置');
      assert.equal(earthLabel.selected,mission.id===id);
      const {ox,oy}=earth.userData;
      const picked=scene.pick([width/2+ox,height/2+oy],width===360?28:16);
      assert.equal(picked,mission.id);
      if(id===mission.id) {
        assert.ok(scene.selRing.visible && scene.selRing.position.equals(anchor));
        assert.ok(Math.hypot(ox,oy)<.01);
      }
      return [ox,oy];
    });
    const gap=Math.hypot(...offsets[0].map((x,i)=>x-offsets[1][i]));
    assert.ok(gap>=(id?19:12));
    console.log(width+'×'+height,id??'未选中','两项均可拾取，图标间距',gap.toFixed(1),'像素');
  }
}
