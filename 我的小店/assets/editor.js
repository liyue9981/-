(function () {
  'use strict';

  var api = window.SHOP_SCENE;
  var assets = window.SHOP_ASSETS || {};

  if (!api || typeof THREE === 'undefined') {
    console.warn('场景编辑器未启动：缺少 THREE 或场景接口。');
    return;
  }

  var scene = api.scene;
  var canvas = api.canvas;
  var stage = api.stage;
  var camera = api.camera;

  var LABELS = {
    coffee: '咖啡杯',
    plate: '餐盘',
    spoon: '勺子',
    cookie: '饼干',
    icecream: '冰淇淋'
  };
  var DEFAULT_SCALE = {
    coffee: 0.42,
    plate: 0.20,
    spoon: 0.34,
    cookie: 0.18,
    icecream: 0.22
  };
  var DEFAULT_SPOTS = [
    [0.8, 2.1], [1.8, 1.8], [-1.4, 2.2], [2.4, 2.4], [-0.4, 2.8]
  ];
  var STORAGE_KEY = 'cobatopan-editor-layout-v1';

  var state = {
    editing: false,
    objects: [],
    selected: null,
    drag: null,
    nextId: 1,
    helper: null,
    saveTimer: null
  };

  var raycaster = new THREE.Raycaster();
  var pointer = new THREE.Vector2();
  var groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  var tempPoint = new THREE.Vector3();

  // ---------- 简易 GLB 解析（适用于本项目生成的模型） ----------
  function decodeBase64(str) {
    var bin = atob(str);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function readAccessor(gltf, bin, index) {
    var acc = gltf.accessors[index];
    var view = gltf.bufferViews[acc.bufferView];
    var comps = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : acc.type === 'VEC4' ? 4 : 1;
    var bytesByType = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
    var size = bytesByType[acc.componentType] || 4;
    var stride = view.byteStride || comps * size;
    var base = (view.byteOffset || 0) + (acc.byteOffset || 0);
    var total = (acc.count - 1) * stride + comps * size;
    var dv = new DataView(bin.buffer, bin.byteOffset + base, total);
    var Ctor = acc.componentType === 5126 ? Float32Array
      : acc.componentType === 5125 ? Uint32Array
      : acc.componentType === 5123 || acc.componentType === 5122 ? Uint16Array
      : Uint8Array;
    var out = new Ctor(acc.count * comps);
    for (var i = 0; i < acc.count; i++) {
      for (var c = 0; c < comps; c++) {
        var p = i * stride + c * size;
        var v = 0;
        if (acc.componentType === 5126) v = dv.getFloat32(p, true);
        else if (acc.componentType === 5125) v = dv.getUint32(p, true);
        else if (acc.componentType === 5123) v = dv.getUint16(p, true);
        else if (acc.componentType === 5122) v = dv.getInt16(p, true);
        else if (acc.componentType === 5121) v = dv.getUint8(p);
        else if (acc.componentType === 5120) v = dv.getInt8(p);
        out[i * comps + c] = v;
      }
    }
    return out;
  }

  function makeMaterial(def) {
    if (!def) return new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
    var pbr = def.pbrMetallicRoughness || {};
    var c = pbr.baseColorFactor || [1, 1, 1, 1];
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(c[0], c[1], c[2]),
      roughness: pbr.roughnessFactor != null ? pbr.roughnessFactor : 0.8,
      metalness: pbr.metallicFactor != null ? pbr.metallicFactor : 0,
      transparent: c[3] < 1,
      opacity: c[3],
      side: def.doubleSided ? THREE.DoubleSide : THREE.FrontSide
    });
  }

  function parseGLB(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('不是有效的 GLB 文件');
    var offset = 12;
    var json = null;
    var bin = null;
    var decoder = new TextDecoder('utf-8');
    while (offset + 8 <= bytes.byteLength) {
      var len = dv.getUint32(offset, true);
      var type = dv.getUint32(offset + 4, true);
      offset += 8;
      var chunk = bytes.subarray(offset, offset + len);
      if (type === 0x4e4f534a) json = JSON.parse(decoder.decode(chunk));
      else if (type === 0x004e4942) bin = chunk;
      offset += len;
    }
    if (!json || !bin) throw new Error('GLB 缺少数据块');

    var root = new THREE.Group();

    function buildNode(nodeIndex) {
      var node = json.nodes[nodeIndex] || {};
      var obj = new THREE.Group();
      obj.name = node.name || ('node_' + nodeIndex);
      if (node.matrix) obj.applyMatrix4(new THREE.Matrix4().fromArray(node.matrix));
      if (node.translation) obj.position.fromArray(node.translation);
      if (node.rotation) obj.quaternion.fromArray(node.rotation);
      if (node.scale) obj.scale.fromArray(node.scale);

      if (node.mesh != null && json.meshes[node.mesh]) {
        var prims = json.meshes[node.mesh].primitives || [];
        for (var pi = 0; pi < prims.length; pi++) {
          var prim = prims[pi];
          var posAcc = prim.attributes && prim.attributes.POSITION;
          if (posAcc == null) continue;
          var geom = new THREE.BufferGeometry();
          geom.setAttribute('position', new THREE.BufferAttribute(readAccessor(json, bin, posAcc), 3));
          if (prim.indices != null) geom.setIndex(new THREE.BufferAttribute(readAccessor(json, bin, prim.indices), 1));
          geom.computeVertexNormals();
          geom.computeBoundingSphere();
          var mesh = new THREE.Mesh(geom, makeMaterial(json.materials ? json.materials[prim.material] : null));
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          obj.add(mesh);
        }
      }
      var children = node.children || [];
      for (var ci = 0; ci < children.length; ci++) obj.add(buildNode(children[ci]));
      return obj;
    }

    var sceneDef = json.scenes[json.scene || 0] || { nodes: [] };
    var nodes = sceneDef.nodes || [];
    for (var ni = 0; ni < nodes.length; ni++) root.add(buildNode(nodes[ni]));
    return root;
  }

  var templates = {};
  function templateFor(asset) {
    if (!templates[asset]) templates[asset] = parseGLB(decodeBase64(assets[asset]));
    return templates[asset].clone(true);
  }

  // ---------- UI ----------
  function injectCSS() {
    var style = document.createElement('style');
    style.textContent = [
      '#btn-editor.on{background:#d8854d;border-color:#d8854d;color:#fff}',
      '#editor-panel{position:fixed;right:28px;top:26px;width:318px;max-height:calc(100vh - 52px);overflow:auto;padding:16px;z-index:12;transition:opacity .2s,transform .2s}',
      '#editor-panel.hidden{opacity:0;transform:translateY(-8px);pointer-events:none}',
      '#editor-panel h2{margin:0;font-size:17px;display:flex;align-items:center;justify-content:space-between}',
      '#editor-panel .ed-sub{margin:6px 0 12px;font-size:11.5px;line-height:1.65;color:#8a7461}',
      '#editor-panel .ed-section{margin-top:13px;padding-top:12px;border-top:1px solid rgba(120,92,64,.14)}',
      '#editor-panel .ed-label{display:block;margin-bottom:7px;font-size:11px;letter-spacing:.12em;color:#a07655;font-weight:700}',
      '#editor-panel .ed-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:7px}',
      '#editor-panel .ed-asset{display:flex;align-items:center;gap:8px;justify-content:flex-start;padding:8px 9px;font-size:12px;text-align:left}',
      '#editor-panel .ed-dot{width:10px;height:10px;border-radius:50%;flex:none;box-shadow:0 0 0 3px rgba(216,133,77,.14)}',
      '#editor-panel .ed-row{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}',
      '#editor-panel .ed-row button{flex:1;padding:7px 8px;font-size:11.5px}',
      '#editor-panel label.ed-field{display:block;margin:8px 0;font-size:11px;color:#8a7461}',
      '#editor-panel label.ed-field span{display:inline-block;width:42px;color:#4a3829;font-weight:700}',
      '#editor-panel input[type=range]{width:calc(100% - 46px);vertical-align:middle;accent-color:#d8854d}',
      '#editor-panel output{font-size:11px;color:#a07655;margin-left:4px}',
      '#editor-panel select{width:100%;padding:7px 8px;border:1px solid rgba(120,92,64,.2);border-radius:9px;background:#fffaf3;color:#4a3829;font-family:inherit;font-size:12px}',
      '#editor-panel input[type=file]{display:none}',
      '#editor-hint{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:11;padding:8px 15px;font-size:11.5px;color:#7a6452;border-radius:999px;transition:opacity .2s}',
      '#editor-hint.hidden{opacity:0;pointer-events:none}',
      '#editor-toast{position:fixed;left:50%;top:24px;transform:translate(-50%,-12px);z-index:30;padding:9px 16px;border-radius:10px;background:rgba(74,56,41,.9);color:#fff8ec;font-size:12px;opacity:0;pointer-events:none;transition:opacity .18s,transform .18s}',
      '#editor-toast.show{opacity:1;transform:translate(-50%,0)}',
      '@media(max-width:700px){#editor-panel{right:12px;top:12px;width:min(320px,calc(100vw - 24px));max-height:calc(100vh - 24px)}#editor-hint{display:none}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function injectUI() {
    injectCSS();

    var controls = document.getElementById('controls');
    var btn = document.createElement('button');
    btn.id = 'btn-editor';
    btn.type = 'button';
    btn.textContent = '场景编辑：关';
    controls.appendChild(btn);

    var panel = document.createElement('div');
    panel.id = 'editor-panel';
    panel.className = 'panel hidden';
    panel.innerHTML = [
      '<h2>场景编辑器 <button id="ed-close" type="button" style="padding:4px 9px;font-size:14px">×</button></h2>',
      '<p class="ed-sub">点资产入库 → 在场景里拖动放置。<b>Q/E</b> 水平转、<b>Z/C</b> 俯仰转、<b>方向键</b> 微调、<b>[ ]</b> 缩放、<b>Delete</b> 删除。</p>',
      '<div class="ed-section"><span class="ed-label">资产库</span><div class="ed-grid" id="ed-assets"></div></div>',
      '<div class="ed-section"><span class="ed-label">已放置</span><select id="ed-object-list"><option value="">（暂无对象）</option></select></div>',
      '<div class="ed-section"><span class="ed-label">对象调整</span>',
      '<label class="ed-field"><span>左右</span><input id="ed-x" type="range" min="-4.5" max="4.5" step="0.05" value="0"><output id="ed-x-out"></output></label>',
      '<label class="ed-field"><span>高低</span><input id="ed-y" type="range" min="0" max="3" step="0.05" value="0"><output id="ed-y-out"></output></label>',
      '<label class="ed-field"><span>前后</span><input id="ed-z" type="range" min="-3.4" max="3.4" step="0.05" value="2"><output id="ed-z-out"></output></label>',
      '<label class="ed-field"><span>水平转</span><input id="ed-r" type="range" min="-180" max="180" step="1" value="0"><output id="ed-r-out"></output></label>',
      '<label class="ed-field"><span>俯仰转</span><input id="ed-rx" type="range" min="-90" max="90" step="1" value="0"><output id="ed-rx-out"></output></label>',
      '<label class="ed-field"><span>大小</span><input id="ed-s" type="range" min="0.05" max="0.8" step="0.01" value="0.4"><output id="ed-s-out"></output></label>',
      '<div class="ed-row"><button id="ed-ground" type="button">落到地面</button><button id="ed-dup" type="button">复制</button><button id="ed-del" type="button">删除</button></div>',
      '</div>',
      '<div class="ed-section"><span class="ed-label">布局</span><div class="ed-row"><button id="ed-save" type="button">保存</button><button id="ed-load" type="button">读取</button><button id="ed-export" type="button">导出 JSON</button></div>',
      '<div class="ed-row"><button id="ed-import" type="button">导入 JSON</button><button id="ed-clear" type="button">清空</button></div><input id="ed-file" type="file" accept="application/json,.json">',
      '</div>'
    ].join('');
    document.body.appendChild(panel);

    var hint = document.createElement('div');
    hint.id = 'editor-hint';
    hint.className = 'panel hidden';
    hint.textContent = '编辑模式：拖动物品移动 · Q/E 水平转 · Z/C 俯仰转 · 方向键微调 · [ ] 缩放 · Delete 删除';
    document.body.appendChild(hint);

    var toast = document.createElement('div');
    toast.id = 'editor-toast';
    document.body.appendChild(toast);

    var assetsBox = document.getElementById('ed-assets');
    Object.keys(LABELS).forEach(function (key) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ed-asset';
      b.dataset.asset = key;
      var colors = { coffee: '#c98654', plate: '#d9d2c3', spoon: '#cfd5d3', cookie: '#d2a25e', icecream: '#f0d7a4' };
      b.innerHTML = '<i class="ed-dot" style="background:' + colors[key] + '"></i>' + LABELS[key];
      assetsBox.appendChild(b);
    });

    return { btn: btn, panel: panel, hint: hint, toast: toast };
  }

  var ui = injectUI();

  function toast(msg) {
    ui.toast.textContent = msg;
    ui.toast.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { ui.toast.classList.remove('show'); }, 1600);
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function round(v, p) { p = p || 100; return Math.round(v * p) / p; }

  function setEditing(on) {
    state.editing = on;
    ui.panel.classList.toggle('hidden', !on);
    ui.hint.classList.toggle('hidden', !on);
    ui.btn.classList.toggle('on', on);
    ui.btn.textContent = '场景编辑：' + (on ? '开' : '关');
    if (!on) selectObject(null);
    if (on) api.setAutoRotate(false);
    canvas.style.cursor = on ? 'grab' : '';
  }

  function removeHelper() {
    if (!state.helper) return;
    scene.remove(state.helper);
    if (state.helper.geometry) state.helper.geometry.dispose();
    if (state.helper.material) state.helper.material.dispose();
    state.helper = null;
  }

  function refreshHelper() {
    removeHelper();
    if (!state.selected) return;
    state.helper = new THREE.BoxHelper(state.selected.root, 0xd8854d);
    state.helper.material.depthTest = false;
    state.helper.material.transparent = true;
    state.helper.material.opacity = 0.85;
    scene.add(state.helper);
  }

  function updateObjectList() {
    var list = document.getElementById('ed-object-list');
    list.innerHTML = '';
    if (!state.objects.length) {
      var empty = document.createElement('option');
      empty.value = '';
      empty.textContent = '（暂无对象）';
      list.appendChild(empty);
      return;
    }
    state.objects.forEach(function (entry) {
      var opt = document.createElement('option');
      opt.value = String(entry.id);
      opt.textContent = entry.name;
      list.appendChild(opt);
    });
    if (state.selected) list.value = String(state.selected.id);
  }

  function syncFields() {
    var s = state.selected;
    var ids = ['ed-x', 'ed-y', 'ed-z', 'ed-r', 'ed-rx', 'ed-s'];
    ids.forEach(function (id) { document.getElementById(id).disabled = !s; });
    if (!s) {
      ['x', 'y', 'z', 'r', 'rx', 's'].forEach(function (k) {
        document.getElementById('ed-' + k + '-out').textContent = '—';
      });
      return;
    }
    var values = {
      x: s.root.position.x, y: s.root.position.y, z: s.root.position.z,
      r: THREE.MathUtils.radToDeg(s.root.rotation.y),
      rx: THREE.MathUtils.radToDeg(s.root.rotation.x),
      s: s.root.scale.x
    };
    Object.keys(values).forEach(function (k) {
      var input = document.getElementById('ed-' + k);
      input.value = clamp(values[k], parseFloat(input.min), parseFloat(input.max));
      document.getElementById('ed-' + k + '-out').textContent = (k === 'r' || k === 'rx') ? Math.round(values[k]) + '°' : round(values[k], 100).toFixed(2);
    });
  }

  function selectObject(entry) {
    state.selected = entry || null;
    refreshHelper();
    updateObjectList();
    syncFields();
  }

  function scheduleSave() {
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () { saveLayout(true); }, 350);
  }

  function serialize() {
    return state.objects.map(function (e) {
      return {
        asset: e.asset,
        name: e.name,
        x: round(e.root.position.x, 1000),
        y: round(e.root.position.y, 1000),
        z: round(e.root.position.z, 1000),
        r: round(THREE.MathUtils.radToDeg(e.root.rotation.y), 10),
        rx: round(THREE.MathUtils.radToDeg(e.root.rotation.x), 10),
        s: round(e.root.scale.x, 1000)
      };
    });
  }

  function saveLayout(silent) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize()));
      if (!silent) toast('布局已保存到本机浏览器');
    } catch (e) {
      if (!silent) toast('保存失败：浏览器不允许本地存储');
    }
  }

  function clearObjects() {
    removeHelper();
    state.objects.forEach(function (e) { scene.remove(e.root); });
    state.objects = [];
    state.selected = null;
    updateObjectList();
    syncFields();
  }

  function addObject(asset, data) {
    if (!assets[asset]) return null;
    var root = templateFor(asset);
    var count = state.objects.length;
    var spot = DEFAULT_SPOTS[count % DEFAULT_SPOTS.length];
    var layer = Math.floor(count / DEFAULT_SPOTS.length) * 0.22;
    var entry = {
      id: state.nextId++,
      asset: asset,
      name: (data && data.name) || (LABELS[asset] + ' ' + count),
      root: root
    };
    root.userData.shopEditor = entry;
    root.position.set(
      data && data.x != null ? data.x : spot[0] + layer,
      data && data.y != null ? data.y : 0,
      data && data.z != null ? data.z : spot[1] + layer
    );
    root.rotation.y = data && data.r != null ? THREE.MathUtils.degToRad(data.r) : 0;
    root.rotation.x = data && data.rx != null ? THREE.MathUtils.degToRad(data.rx) : 0;
    root.scale.setScalar(data && data.s != null ? data.s : DEFAULT_SCALE[asset]);
    root.traverse(function (o) {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.userData.shopEditorRoot = root;
      }
    });
    scene.add(root);
    state.objects.push(entry);
    selectObject(entry);
    scheduleSave();
    return entry;
  }

  function applyLayout(list) {
    clearObjects();
    if (!Array.isArray(list)) return;
    list.forEach(function (item) {
      if (item && assets[item.asset]) addObject(item.asset, item);
    });
    saveLayout(true);
  }

  function loadLayout(notify) {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) applyLayout(JSON.parse(raw));
      else if (notify) toast('没有找到已保存的布局');
    } catch (e) {
      if (notify) toast('读取布局失败');
    }
  }

  function findRoot(obj) {
    while (obj) {
      if (obj.userData && obj.userData.shopEditorRoot) return obj.userData.shopEditorRoot;
      obj = obj.parent;
    }
    return null;
  }

  function setPointer(e) {
    var r = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
  }

  function groundPoint(e) {
    setPointer(e);
    if (raycaster.ray.intersectPlane(groundPlane, tempPoint)) return tempPoint;
    return null;
  }

  function pickObject(e) {
    setPointer(e);
    var roots = state.objects.map(function (o) { return o.root; });
    if (!roots.length) return null;
    var hits = raycaster.intersectObjects(roots, true);
    if (!hits.length) return null;
    return findRoot(hits[0].object);
  }

  // ---------- 交互 ----------
  canvas.addEventListener('pointerdown', function (e) {
    if (!state.editing || e.button !== 0) return;
    var root = pickObject(e);
    if (!root) { selectObject(null); return; }
    var entry = root.userData.shopEditor;
    selectObject(entry);
    var p = groundPoint(e);
    if (!p) return;
    state.drag = {
      pointerId: e.pointerId,
      root: root,
      dx: root.position.x - p.x,
      dz: root.position.z - p.z,
      moved: 0
    };
    api.setAutoRotate(false);
    e.stopImmediatePropagation();
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  }, true);

  canvas.addEventListener('pointermove', function (e) {
    if (!state.editing || !state.drag || e.pointerId !== state.drag.pointerId) return;
    var p = groundPoint(e);
    if (p) {
      state.drag.root.position.x = clamp(p.x + state.drag.dx, -4.5, 4.5);
      state.drag.root.position.z = clamp(p.z + state.drag.dz, -3.4, 3.4);
      state.drag.moved += 1;
      if (state.helper) state.helper.update();
      syncFields();
      scheduleSave();
    }
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);

  function endDrag(e) {
    if (!state.drag) return;
    if (e.pointerId != null && e.pointerId !== state.drag.pointerId) return;
    state.drag = null;
    canvas.style.cursor = state.editing ? 'grab' : '';
    e.stopImmediatePropagation();
    saveLayout(true);
  }
  canvas.addEventListener('pointerup', endDrag, true);
  canvas.addEventListener('pointercancel', endDrag, true);

  ui.btn.addEventListener('click', function () { setEditing(!state.editing); });
  document.getElementById('ed-close').addEventListener('click', function () { setEditing(false); });

  document.getElementById('ed-assets').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-asset]');
    if (!b) return;
    if (!state.editing) setEditing(true);
    addObject(b.dataset.asset);
    toast('已添加 ' + LABELS[b.dataset.asset] + '，拖动画面中的物品即可摆放');
  });

  document.getElementById('ed-object-list').addEventListener('change', function (e) {
    var id = parseInt(e.target.value, 10);
    var entry = null;
    for (var i = 0; i < state.objects.length; i++) {
      if (state.objects[i].id === id) { entry = state.objects[i]; break; }
    }
    selectObject(entry);
  });

  ['x', 'y', 'z', 'r', 'rx', 's'].forEach(function (k) {
    document.getElementById('ed-' + k).addEventListener('input', function (e) {
      if (!state.selected) return;
      var v = parseFloat(e.target.value);
      if (k === 'r') state.selected.root.rotation.y = THREE.MathUtils.degToRad(v);
      else if (k === 'rx') state.selected.root.rotation.x = THREE.MathUtils.degToRad(v);
      else if (k === 's') state.selected.root.scale.setScalar(v);
      else state.selected.root.position[k] = v;
      if (state.helper) state.helper.update();
      syncFields();
      scheduleSave();
    });
  });

  document.getElementById('ed-ground').addEventListener('click', function () {
    if (!state.selected) return;
    state.selected.root.position.y = 0;
    if (state.helper) state.helper.update();
    syncFields();
    saveLayout(true);
  });

  document.getElementById('ed-dup').addEventListener('click', function () {
    if (!state.selected) return;
    var s = state.selected;
    var copy = addObject(s.asset, {
      name: s.name + ' 副本',
      x: s.root.position.x + 0.32,
      y: s.root.position.y,
      z: s.root.position.z + 0.32,
      r: THREE.MathUtils.radToDeg(s.root.rotation.y),
      rx: THREE.MathUtils.radToDeg(s.root.rotation.x),
      s: s.root.scale.x
    });
    if (copy) toast('已复制对象');
  });

  document.getElementById('ed-del').addEventListener('click', function () {
    if (!state.selected) return;
    var s = state.selected;
    scene.remove(s.root);
    state.objects.splice(state.objects.indexOf(s), 1);
    selectObject(null);
    saveLayout(true);
    toast('已删除 ' + s.name);
  });

  document.getElementById('ed-save').addEventListener('click', function () { saveLayout(false); });
  document.getElementById('ed-load').addEventListener('click', function () { loadLayout(true); toast('已读取布局'); });
  document.getElementById('ed-clear').addEventListener('click', function () {
    if (!state.objects.length) return;
    if (!window.confirm('确定清空所有已放置的 3D 资产吗？')) return;
    clearObjects();
    saveLayout(true);
    toast('已清空');
  });
  document.getElementById('ed-export').addEventListener('click', function () {
    var data = JSON.stringify({ version: 1, objects: serialize() }, null, 2);
    var blob = new Blob([data], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'cobatopan-layout.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('布局 JSON 已导出');
  });
  document.getElementById('ed-import').addEventListener('click', function () {
    document.getElementById('ed-file').click();
  });
  document.getElementById('ed-file').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        var list = Array.isArray(data) ? data : data.objects;
        if (!Array.isArray(list)) throw new Error('格式不正确');
        applyLayout(list);
        toast('已导入 ' + list.length + ' 个对象');
      } catch (err) {
        toast('导入失败：JSON 格式不正确');
      }
      e.target.value = '';
    };
    reader.readAsText(f);
  });

  window.addEventListener('keydown', function (e) {
    if (!state.editing || !state.selected) return;
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    var s = state.selected;
    var step = e.shiftKey ? 0.4 : 0.12;
    var used = true;
    var k = e.key;
    if (k === 'ArrowLeft') s.root.position.x -= step;
    else if (k === 'ArrowRight') s.root.position.x += step;
    else if (k === 'ArrowUp') s.root.position.z -= step;
    else if (k === 'ArrowDown') s.root.position.z += step;
    else if (k === 'q' || k === 'Q') s.root.rotation.y -= THREE.MathUtils.degToRad(10);
    else if (k === 'e' || k === 'E') s.root.rotation.y += THREE.MathUtils.degToRad(10);
    else if (k === 'z' || k === 'Z') s.root.rotation.x -= THREE.MathUtils.degToRad(10);
    else if (k === 'c' || k === 'C') s.root.rotation.x += THREE.MathUtils.degToRad(10);
    else if (k === '[') s.root.scale.multiplyScalar(0.92);
    else if (k === ']') s.root.scale.multiplyScalar(1.08);
    else if (k === 'Delete' || k === 'Backspace') {
      scene.remove(s.root);
      state.objects.splice(state.objects.indexOf(s), 1);
      selectObject(null);
      toast('已删除对象');
    } else used = false;
    if (!used) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    s.root.position.x = clamp(s.root.position.x, -4.5, 4.5);
    s.root.position.z = clamp(s.root.position.z, -3.4, 3.4);
    s.root.rotation.x = THREE.MathUtils.degToRad(clamp(THREE.MathUtils.radToDeg(s.root.rotation.x), -90, 90));
    var scale = s.root.scale.x;
    s.root.scale.setScalar(clamp(scale, 0.05, 0.8));
    if (state.helper) state.helper.update();
    syncFields();
    scheduleSave();
  }, true);

  // 对外提供少量接口，便于自动化验证和外部页面调用
  window.SHOP_EDITOR = {
    addObject: addObject,
    applyLayout: applyLayout,
    serialize: serialize,
    setEditing: setEditing,
    objectCount: function () { return state.objects.length; },
    isEditing: function () { return state.editing; }
  };

  // 首屏恢复本机保存的布局
  loadLayout(false);
})();
