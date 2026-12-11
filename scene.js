(function () {
  'use strict';

  var canvas = document.getElementById('scene');
  var stage = document.getElementById('stage');
  var loading = document.getElementById('loading');
  var tooltip = document.getElementById('tooltip');
  var card = document.getElementById('card');
  var cardTitle = document.getElementById('card-title');
  var cardDesc = document.getElementById('card-desc');
  var menuDialog = document.getElementById('menu-dialog');
  var btnDay = document.getElementById('btn-day');
  var btnRotate = document.getElementById('btn-rotate');
  var btnReset = document.getElementById('btn-reset');

  if (typeof THREE === 'undefined') {
    document.getElementById('load-sub').textContent = '没有找到 three.js，请确认 vendor 文件夹完整。';
    return;
  }

  // ---------- 渲染器与场景 ----------
  var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  var scene = new THREE.Scene();
  var DAY_BG = new THREE.Color('#f6f1e8');
  var NIGHT_BG = new THREE.Color('#171e35');
  scene.background = DAY_BG.clone();

  var FRUSTUM = 9.2;
  var CAM_TARGET = new THREE.Vector3(0, 1.35, 0);
  var camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 120);

  // ---------- 灯光 ----------
  var hemi = new THREE.HemisphereLight('#fff5e2', '#b6a48c', 1.55);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight('#fff0d4', 2.05);
  sun.position.set(7, 13, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -10;
  sun.shadow.camera.right = 10;
  sun.shadow.camera.top = 10;
  sun.shadow.camera.bottom = -10;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 40;
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 3;
  scene.add(sun);
  var fill = new THREE.DirectionalLight('#d9e6ff', 0.4);
  fill.position.set(-8, 6, -7);
  scene.add(fill);
  var shopLight = new THREE.PointLight('#ffbb72', 0, 7, 2);
  shopLight.position.set(0, 2.1, 0.4);
  scene.add(shopLight);
  var interiorLight = new THREE.PointLight('#ffd7a3', 3.8, 7, 2);
  interiorLight.position.set(0, 2.4, -0.9);
  scene.add(interiorLight);

  // ---------- 通用工具 ----------
  function mat(color, opts) {
    var o = { color: color, roughness: 0.86, metalness: 0.0 };
    if (opts) { for (var k in opts) { if (opts.hasOwnProperty(k)) o[k] = opts[k]; } }
    return new THREE.MeshStandardMaterial(o);
  }

  function addBox(parent, w, h, d, material, x, y, z, opts) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = !(opts && opts.cast === false);
    m.receiveShadow = !(opts && opts.receive === false);
    parent.add(m);
    return m;
  }

  function addCylinder(parent, rt, rb, h, material, x, y, z, seg) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 14), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function canvasTexture(w, h, draw) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');
    draw(ctx, w, h);
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  var interactive = [];
  var glowMats = [];

  function markInteractive(group, title, desc) {
    group.userData.info = { title: title, desc: desc };
    interactive.push(group);
    return group;
  }

  // ---------- 贴图 ----------
  var shadowTex = canvasTexture(256, 256, function (ctx, w, h) {
    var g = ctx.createRadialGradient(128, 128, 10, 128, 128, 126);
    g.addColorStop(0, 'rgba(78,58,40,0.32)');
    g.addColorStop(1, 'rgba(78,58,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });

  var groundTex = canvasTexture(512, 512, function (ctx, w, h) {
    ctx.strokeStyle = 'rgba(146,120,92,0.16)';
    ctx.lineWidth = 2;
    for (var i = 0; i <= 8; i++) {
      var p = i * w / 8;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(w, p); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(146,120,92,0.12)';
    for (var j = 0; j < 130; j++) {
      var x = (j * 137.51) % w;
      var y = (j * 89.37) % h;
      ctx.fillRect(x, y, 3, 3);
    }
  });

  function stripeTexture(scallop) {
    return canvasTexture(1024, 256, function (ctx, w, h) {
      var n = 12, sw = w / n;
      for (var i = 0; i < n; i++) {
        ctx.fillStyle = (i % 2 === 0) ? '#f8e9c8' : '#d4874b';
        ctx.fillRect(i * sw, 0, sw + 1, scallop ? 178 : h);
        if (scallop) {
          ctx.beginPath();
          ctx.arc(i * sw + sw / 2, 178, sw / 2, 0, Math.PI);
          ctx.fill();
        }
      }
    });
  }
  var roofStripeTex = stripeTexture(false);
  var valanceTex = stripeTexture(true);

  var signTex = canvasTexture(1200, 180, function (ctx, w, h) {
    ctx.fillStyle = '#f2ddb2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#a8673e';
    ctx.lineWidth = 9;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#b4512c';
    ctx.font = 'bold 92px Georgia, serif';
    ctx.fillText('COBATOPAN', 36, h / 2 + 3);
    ctx.fillStyle = '#9c623c';
    ctx.font = 'bold 42px Georgia, serif';
    ctx.fillText('FACTORY', 900, h / 2 - 15);
    ctx.font = '20px Georgia, serif';
    ctx.fillText('The sweetest corner', 898, h / 2 + 35);
  });

  var openTex = canvasTexture(256, 96, function (ctx, w, h) {
    ctx.fillStyle = '#e2964d';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fff4dd';
    ctx.lineWidth = 5;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 52px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OPEN', w / 2, h / 2 + 2);
  });

  function posterTexture(title, sub) {
    return canvasTexture(256, 340, function (ctx, w, h) {
      ctx.fillStyle = '#f5e8cc';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#b98a5e';
      ctx.lineWidth = 6;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.fillStyle = '#a85c3c';
      ctx.textAlign = 'center';
      ctx.font = 'bold 52px Georgia, serif';
      ctx.fillText(title, w / 2, 130);
      ctx.fillStyle = '#7a634d';
      ctx.font = '28px "Microsoft YaHei", sans-serif';
      ctx.fillText(sub, w / 2, 195);
      ctx.fillRect(56, 230, 144, 4);
      ctx.font = '22px Georgia, serif';
      ctx.fillText('fresh daily', w / 2, 275);
    });
  }

  var boardTex = canvasTexture(512, 700, function (ctx, w, h) {
    ctx.fillStyle = '#2b4a3f';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 6;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.fillStyle = '#f6f1e2';
    ctx.textAlign = 'center';
    ctx.font = 'bold 60px "Microsoft YaHei", sans-serif';
    ctx.fillText('今日特调', w / 2, 118);
    ctx.font = '28px Georgia, serif';
    ctx.fillText("TODAY'S SPECIAL", w / 2, 172);
    ctx.strokeStyle = '#f6f1e2';
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.ellipse(w / 2, 348, 78, 66, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w / 2 - 60, 306); ctx.lineTo(w / 2 - 70, 246); ctx.lineTo(w / 2 - 18, 288); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w / 2 + 60, 306); ctx.lineTo(w / 2 + 70, 246); ctx.lineTo(w / 2 + 18, 288); ctx.stroke();
    ctx.fillStyle = '#f6f1e2';
    ctx.beginPath(); ctx.ellipse(w / 2 - 27, 338, 7, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(w / 2 + 27, 338, 7, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(w / 2 - 9, 370); ctx.lineTo(w / 2 + 9, 370); ctx.lineTo(w / 2, 383); ctx.fill();
    ctx.font = '27px "Microsoft YaHei", sans-serif';
    ctx.fillText('咖啡 / 甜点', w / 2, 510);
    ctx.font = '22px Georgia, serif';
    ctx.fillText('since 1998', w / 2, 558);
    ctx.font = '21px "Microsoft YaHei", sans-serif';
    ctx.fillText('欢迎光临', w / 2, 628);
  });

  // ---------- 底座 ----------
  var shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 11),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -0.53;
  scene.add(shadowPlane);

  addBox(scene, 9.7, 0.08, 7.7, mat('#d9c9ae'), 0, -0.47, 0);
  addBox(scene, 9.6, 0.44, 7.6, mat('#eee4d2'), 0, -0.22, 0);
  var ground = new THREE.Mesh(
    new THREE.PlaneGeometry(9.55, 7.55),
    new THREE.MeshBasicMaterial({ map: groundTex, transparent: true, depthWrite: false })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.004;
  scene.add(ground);

  // ---------- 店面主体 ----------
  var building = new THREE.Group();
  scene.add(building);
  // 外墙用分段墙体拼成，给门和橱窗留出真正的开口
  var wallMat = mat('#e9d9be');
  var frontZ = 0.22;
  addBox(building, 5.0, 1.29, 0.16, wallMat, -0.1, 2.955, frontZ);
  // 底部墙体在门洞处断开，避免挡住门口
  addBox(building, 1.8, 0.75, 0.16, wallMat, -1.7, 0.475, frontZ);
  addBox(building, 2.1, 0.75, 0.16, wallMat, 1.35, 0.475, frontZ);
  addBox(building, 0.355, 1.46, 0.16, wallMat, -2.4225, 1.58, frontZ);
  addBox(building, 0.395, 1.46, 0.16, wallMat, -0.9975, 1.58, frontZ);
  addBox(building, 0.33, 1.46, 0.16, wallMat, 0.465, 1.58, frontZ);
  addBox(building, 0.31, 1.46, 0.16, wallMat, 2.245, 1.58, frontZ);
  addBox(building, 0.16, 3.6, 2.8, wallMat, -2.52, 1.8, -1.1);
  addBox(building, 0.16, 3.6, 2.8, wallMat, 2.32, 1.8, -1.1);
  addBox(building, 5.0, 3.6, 0.16, wallMat, -0.1, 1.8, -2.42);
  addBox(building, 0.03, 3.55, 2.78, mat('#dcc7a5'), 2.405, 1.8, -1.1, { cast: false });
  addBox(building, 5.2, 0.16, 3.0, mat('#cdb694'), -0.1, 3.66, -1.1);
  addBox(building, 5.12, 0.2, 2.92, mat('#c5ae8e'), -0.1, 0.1, -1.1);

  // ---------- 店内 ----------
  var interior = new THREE.Group();
  scene.add(interior);
  addBox(interior, 4.7, 0.08, 2.6, mat('#c9955f'), -0.1, 0.2, -1.1);
  for (var fi = 0; fi < 9; fi++) {
    addBox(interior, 4.7, 0.012, 0.02, mat('#a97145'), -0.1, 0.245, -2.25 + fi * 0.29, { cast: false });
  }
  addBox(interior, 4.7, 3.4, 0.05, mat('#f2e5cc'), -0.1, 1.85, -2.33);
  addBox(interior, 4.7, 0.05, 2.6, mat('#f6ead5'), -0.1, 3.55, -1.1);

  // 柜台与展示柜
  addBox(interior, 2.3, 0.85, 0.62, mat('#a77952'), -0.2, 0.67, -1.15);
  addBox(interior, 2.4, 0.08, 0.72, mat('#c99a6c'), -0.2, 1.13, -1.15);
  addBox(interior, 1.05, 0.34, 0.46, mat('#ded1b7', { roughness: 0.3 }), 0.55, 1.35, -1.15);
  var breadMat = mat('#d9a45f');
  for (var bi = 0; bi < 5; bi++) {
    var bread = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), breadMat);
    bread.scale.set(1, 0.6, 1.25);
    bread.position.set(-1.05 + bi * 0.26, 1.27, -1.15);
    bread.castShadow = true;
    interior.add(bread);
  }

  // 后墙货架与罐子
  addBox(interior, 3.5, 0.08, 0.28, mat('#9c704c'), -0.3, 1.85, -2.22);
  addBox(interior, 3.5, 0.08, 0.28, mat('#9c704c'), -0.3, 2.5, -2.22);
  var jarMat = mat('#c9d0b8');
  for (var ji = 0; ji < 6; ji++) {
    addCylinder(interior, 0.08, 0.08, 0.2, jarMat, -1.75 + (ji % 3) * 0.55, ji < 3 ? 2.02 : 2.67, -2.22, 10);
  }

  // 吊灯
  var lampMat = mat('#ffe0ad', { emissive: new THREE.Color('#ffc878'), emissiveIntensity: 0.7 });
  for (var hi = 0; hi < 2; hi++) {
    var lx = -1.1 + hi * 2.2;
    addCylinder(interior, 0.012, 0.012, 0.45, mat('#8b6448'), lx, 3.3, -1.1, 6);
    var shade = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.22, 12, 1, true), lampMat);
    shade.position.set(lx, 3.02, -1.1);
    interior.add(shade);
    var glow = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff1cf' }));
    glow.position.set(lx, 2.94, -1.1);
    interior.add(glow);
  }

  // 屋顶小物件
  addBox(scene, 0.62, 0.55, 0.62, mat('#d8d2c3'), -1.9, 3.98, -1.7);
  addBox(scene, 0.5, 0.42, 0.5, mat('#c8c0af'), -1.18, 3.92, -1.85);
  addCylinder(scene, 0.085, 0.085, 0.68, mat('#b4a794'), -2.18, 4.05, -2.05, 12);

  // 木地板与门口地垫
  addBox(scene, 4.2, 0.09, 1.9, mat('#c9905d'), 0.1, 0.05, 1.25);
  for (var pi = 0; pi < 7; pi++) {
    addBox(scene, 4.2, 0.014, 0.022, mat('#a97248'), 0.1, 0.101, 0.42 + pi * 0.27, { cast: false });
  }
  addBox(scene, 0.92, 0.02, 0.5, mat('#8f7256'), -0.25, 0.11, 0.82, { cast: false });

  // ---------- 招牌 ----------
  var signGroup = new THREE.Group();
  scene.add(signGroup);
  addBox(signGroup, 4.68, 0.6, 0.12, mat('#9d6740'), 0.1, 2.72, 0.35);
  var signFace = new THREE.Mesh(
    new THREE.PlaneGeometry(4.5, 0.52),
    new THREE.MeshBasicMaterial({ map: signTex })
  );
  signFace.position.set(0.1, 2.72, 0.42);
  signGroup.add(signFace);
  signGroup.position.y = 1.3;
  addBox(signGroup, 0.12, 0.3, 0.12, mat('#8b6448'), -1.7, 2.35, 0.35);
  addBox(signGroup, 0.12, 0.3, 0.12, mat('#8b6448'), 1.9, 2.35, 0.35);
  markInteractive(signGroup, '店门口的招牌', 'COBATOPAN FACTORY —— 一家藏在街角的甜品小店。招牌上的字是店主一笔一笔写出来的。');

  // ---------- 遮阳棚 ----------
  var awning = new THREE.Group();
  scene.add(awning);
  var awningRoof = addBox(
    awning, 5.45, 0.09, 1.2,
    new THREE.MeshStandardMaterial({ map: roofStripeTex, roughness: 0.92, side: THREE.DoubleSide }),
    -0.1, 3.55, 0.93
  );
  awningRoof.rotation.x = 0.28;
  var valance = new THREE.Mesh(
    new THREE.PlaneGeometry(5.45, 0.22),
    new THREE.MeshStandardMaterial({
      map: valanceTex, transparent: true, alphaTest: 0.45,
      roughness: 0.92, side: THREE.DoubleSide
    })
  );
  valance.position.set(-0.1, 3.27, 1.53);
  valance.castShadow = true;
  awning.add(valance);
  for (var li = 0; li < 9; li++) {
    var bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.052, 10, 10),
      new THREE.MeshBasicMaterial({ color: '#ffe0a8' })
    );
    bulb.position.set(-2.55 + li * 0.61, 3.21, 1.59);
    awning.add(bulb);
  }
  markInteractive(awning, '条纹遮阳棚', '奶白和焦糖色交替的条纹，是这家小店最醒目的标志。傍晚灯串亮起来时会特别温暖。');

  // ---------- 店门（可点击开合） ----------
  var doorGroup = new THREE.Group();
  doorGroup.position.set(-0.25, 0, 0.36);
  scene.add(doorGroup);
  var doorFrameMat = mat('#90694b');
  addBox(doorGroup, 0.08, 2.2, 0.12, doorFrameMat, -0.53, 1.2, 0);
  addBox(doorGroup, 0.08, 2.2, 0.12, doorFrameMat, 0.53, 1.2, 0);
  addBox(doorGroup, 1.14, 0.08, 0.12, doorFrameMat, 0, 2.26, 0);
  addBox(doorGroup, 1.14, 0.06, 0.12, doorFrameMat, 0, 0.12, 0);

  var doorPivot = new THREE.Group();
  doorPivot.position.set(-0.49, 0, 0);
  doorGroup.add(doorPivot);
  addBox(doorPivot, 0.98, 2.04, 0.14, mat('#a9c1c3'), 0.49, 1.2, 0.02);
  addBox(doorPivot, 0.78, 0.72, 0.025, mat('#d5e4e2', { roughness: 0.28 }), 0.49, 1.73, 0.1, { cast: false });
  addBox(doorPivot, 0.78, 0.16, 0.025, mat('#f2e3c6'), 0.49, 1.3, 0.1, { cast: false });
  var openSign = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.23),
    new THREE.MeshBasicMaterial({ map: openTex, transparent: true })
  );
  openSign.position.set(0.5, 1.06, 0.11);
  doorPivot.add(openSign);
  addBox(doorPivot, 0.055, 0.22, 0.07, mat('#d5a25e'), 0.87, 1.0, 0.13);
  addBox(doorGroup, 1.32, 0.08, 0.34, mat('#bba78b'), 0, 0.04, 0.25);

  var doorOpen = 0, doorTarget = 0;
  doorGroup.userData.isDoor = true;
  markInteractive(doorGroup, '浅蓝色的店门', '点击这扇门就能推门进去，看看店里的柜台和面包架。再点一次可以关门。');

  // ---------- 橱窗 ----------
  function makeWindow(x, y, w, h, title, sub) {
    var g = new THREE.Group();
    g.position.set(x, y, 0.36);
    scene.add(g);
    addBox(g, w + 0.14, h + 0.14, 0.1, mat('#8b6448'), 0, 0, 0);
    var glassMat = mat('#61747a', {
      roughness: 0.24, metalness: 0.14,
      emissive: new THREE.Color('#ffcb86'), emissiveIntensity: 0
    });
    glowMats.push(glassMat);
    addBox(g, w, h, 0.02, glassMat, 0, 0, 0.07, { cast: false });
    addBox(g, 0.05, h, 0.045, mat('#8b6448'), 0, 0, 0.095, { cast: false });
    addBox(g, w, 0.05, 0.045, mat('#8b6448'), 0, 0, 0.095, { cast: false });
    var poster = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.34, h * 0.48),
      new THREE.MeshBasicMaterial({ map: posterTexture(title, sub), transparent: true })
    );
    poster.position.set(-w * 0.24, -h * 0.13, 0.102);
    g.add(poster);
    var poster2 = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.28, h * 0.34),
      new THREE.MeshBasicMaterial({ map: posterTexture('MENU', '手作菜单'), transparent: true })
    );
    poster2.position.set(w * 0.25, h * 0.18, 0.102);
    g.add(poster2);
    markInteractive(g, '橱窗', '透过玻璃能看到店里手写的菜单和小海报。夜里暖黄的灯光会从这里漏出来。');
    g.userData.isWindow = true;
    return g;
  }
  makeWindow(-1.72, 1.58, 1.05, 1.36, 'BREAD', '今日出炉');
  makeWindow(1.36, 1.58, 1.46, 1.46, 'CAKE', '甜点时间');

  // ---------- 空调外机 ----------
  var ac = new THREE.Group();
  ac.position.set(-2.7, 1.68, -0.55);
  ac.rotation.y = -Math.PI / 2;
  scene.add(ac);
  addBox(ac, 0.96, 0.72, 0.34, mat('#e5e2d7'), 0, 0, 0);
  addBox(ac, 0.72, 0.42, 0.02, mat('#b9b6ab'), 0, 0.02, 0.18, { cast: false });
  for (var ai = 0; ai < 5; ai++) {
    addBox(ac, 0.7, 0.02, 0.026, mat('#8d8a80'), 0, -0.14 + ai * 0.08, 0.2, { cast: false });
  }
  addBox(ac, 0.9, 0.05, 0.05, mat('#cfccc0'), 0, -0.36, 0.14, { cast: false });
  addCylinder(scene, 0.035, 0.035, 1.35, mat('#a9a79e'), -2.9, 0.72, -0.55, 8);

  // ---------- 绿植 ----------
  function makePlant(scale, leafColor, potColor) {
    var g = new THREE.Group();
    var potMat = mat(potColor || '#c47a52');
    addCylinder(g, 0.24, 0.18, 0.38, potMat, 0, 0.19, 0, 14);
    addCylinder(g, 0.26, 0.26, 0.06, mat('#ad6a45'), 0, 0.37, 0, 14);
    addCylinder(g, 0.22, 0.22, 0.02, mat('#6a513b'), 0, 0.405, 0, 14);
    addCylinder(g, 0.025, 0.035, 0.5, mat('#6f7a45'), 0, 0.65, 0, 8);
    var leafMat = mat(leafColor || '#708d56', { flatShading: true });
    var positions = [[0, 0.98, 0], [0.22, 0.86, 0.08], [-0.2, 0.9, -0.06], [0.05, 1.12, -0.16], [-0.08, 1.18, 0.14]];
    for (var i = 0; i < positions.length; i++) {
      var leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(i % 2 ? 0.23 : 0.28, 0), leafMat);
      leaf.position.set(positions[i][0], positions[i][1], positions[i][2]);
      leaf.castShadow = true;
      g.add(leaf);
    }
    g.scale.setScalar(scale);
    return g;
  }
  var plantA = makePlant(0.92, '#6f8d55', '#c47a52'); plantA.position.set(-2.2, 0, 0.95); scene.add(plantA);
  var plantB = makePlant(1.05, '#789456', '#d2a06a'); plantB.position.set(2.2, 0, 1.2); scene.add(plantB);
  var plantC = makePlant(0.8, '#63824d', '#8fa38d'); plantC.position.set(1.78, 0, 2.35); scene.add(plantC);

  var tree = new THREE.Group();
  tree.position.set(2.92, 0, -0.1);
  scene.add(tree);
  addCylinder(tree, 0.34, 0.28, 0.44, mat('#7f9a84'), 0, 0.22, 0, 14);
  addCylinder(tree, 0.09, 0.13, 1.72, mat('#8a6d4c'), 0, 1.16, 0, 10);
  var leafMats = [mat('#6f8b55', { flatShading: true }), mat('#809b5f', { flatShading: true }), mat('#5f7d4c', { flatShading: true })];
  var clusters = [[0, 2.0, 0, 0.54], [0.42, 1.85, 0.18, 0.43], [-0.36, 1.9, -0.14, 0.45], [0.04, 2.43, -0.1, 0.4], [-0.2, 2.27, 0.32, 0.38]];
  for (var ci = 0; ci < clusters.length; ci++) {
    var cl = new THREE.Mesh(new THREE.IcosahedronGeometry(clusters[ci][3], 0), leafMats[ci % 3]);
    cl.position.set(clusters[ci][0], clusters[ci][1], clusters[ci][2]);
    cl.castShadow = true;
    tree.add(cl);
  }
  markInteractive(tree, '门前的绿植角', '店主精心照料的绿植，让小店一年四季都很有生气。最高的那棵树已经和店面一样高了。');
  tree.userData.isPlantCorner = true;

  // ---------- 冰淇淋 ----------
  var ice = new THREE.Group();
  ice.position.set(0.95, 0, 2.0);
  scene.add(ice);
  var cone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.56, 16), mat('#d2a36a'));
  cone.rotation.z = Math.PI;
  cone.position.y = 0.34;
  cone.castShadow = true;
  ice.add(cone);
  var creamMat = mat('#fbf0d8', { roughness: 0.72 });
  var scoops = [[0, 0.68, 0, 0.25], [0.07, 0.86, 0.02, 0.21], [-0.02, 1.02, -0.02, 0.17], [0.04, 1.15, 0.01, 0.12]];
  for (var si = 0; si < scoops.length; si++) {
    var scoop = new THREE.Mesh(new THREE.SphereGeometry(scoops[si][3], 16, 12), creamMat);
    scoop.position.set(scoops[si][0], scoops[si][1], scoops[si][2]);
    scoop.castShadow = true;
    ice.add(scoop);
  }
  var cherry = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), mat('#c45c4c'));
  cherry.position.set(0.04, 1.28, 0.01);
  ice.add(cherry);
  markInteractive(ice, '招牌软冰淇淋', '香草口味的软冰淇淋，一层一层卷上去，每天限量 30 支，卖完就真的没有了。');

  // ---------- 小黑板 ----------
  var board = new THREE.Group();
  board.position.set(-3.08, 0, 1.92);
  board.rotation.y = -0.16;
  scene.add(board);
  var frameMat = mat('#8b6448');
  var frontBoard = addBox(board, 0.98, 1.38, 0.06, frameMat, 0, 0.79, 0.1);
  frontBoard.rotation.x = -0.22;
  var boardFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.85, 1.24),
    new THREE.MeshBasicMaterial({ map: boardTex })
  );
  boardFace.position.z = 0.035;
  frontBoard.add(boardFace);
  var backBoard = addBox(board, 0.98, 1.38, 0.06, frameMat, 0, 0.79, -0.28);
  backBoard.rotation.x = 0.22;
  addBox(board, 0.86, 0.05, 0.05, frameMat, 0, 0.55, -0.06, { cast: false });
  markInteractive(board, '门口的小黑板', '每天手写的今日特调都写在这里。上面那只小猫，是店主养的第一只猫。');
  board.userData.isBoard = true;

  // ---------- 小黑板旁的小橘猫 ----------
  var CAT_SPOT = new THREE.Vector3(-2.32, 0, 2.12);
  var CAT_HIDE = new THREE.Vector3(-3.02, -0.18, 1.54);

  function makeCat() {
    var g = new THREE.Group();
    var fur = mat('#e28b3c', { flatShading: true, roughness: 0.92 });
    var furDark = mat('#c5702b', { flatShading: true, roughness: 0.92 });
    var cream = mat('#f7dcb0', { flatShading: true, roughness: 0.95 });
    var pink = mat('#e08d84', { flatShading: true });
    var dark = mat('#3b2c25', { flatShading: true });

    var body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), fur);
    body.scale.set(0.88, 1.12, 0.78);
    body.position.set(0, 0.28, 0);
    body.castShadow = true;
    g.add(body);

    var chest = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), cream);
    chest.scale.set(0.85, 1.25, 0.55);
    chest.position.set(0, 0.26, 0.19);
    g.add(chest);

    var head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.205, 1), fur);
    head.scale.set(1.05, 0.95, 0.92);
    head.position.set(0, 0.62, 0.06);
    head.castShadow = true;
    g.add(head);

    [-1, 1].forEach(function (side) {
      var ear = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.17, 4), fur);
      ear.position.set(side * 0.13, 0.79, 0.03);
      ear.rotation.z = -side * 0.22;
      ear.castShadow = true;
      g.add(ear);
      var inner = new THREE.Mesh(new THREE.ConeGeometry(0.043, 0.1, 4), pink);
      inner.position.set(side * 0.13, 0.785, 0.078);
      inner.rotation.z = -side * 0.22;
      g.add(inner);

      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.029, 8, 6), dark);
      eye.position.set(side * 0.079, 0.648, 0.219);
      g.add(eye);
      var glint = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 4), mat('#fffaf0'));
      glint.position.set(side * 0.079 - 0.008, 0.655, 0.243);
      g.add(glint);

      var cheek = new THREE.Mesh(new THREE.IcosahedronGeometry(0.052, 0), cream);
      cheek.scale.set(1, 0.7, 0.55);
      cheek.position.set(side * 0.056, 0.578, 0.203);
      g.add(cheek);
      for (var wi = 0; wi < 2; wi++) {
        var whisker = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.005, 0.005), cream);
        whisker.position.set(side * 0.16, 0.582 - wi * 0.03, 0.19);
        whisker.rotation.z = side * (0.1 - wi * 0.22);
        g.add(whisker);
      }
    });

    var nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.03, 3), pink);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.6, 0.245);
    g.add(nose);

    [-1, 1].forEach(function (side) {
      var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.046, 0.26, 7), fur);
      leg.position.set(side * 0.105, 0.15, 0.17);
      leg.castShadow = true;
      g.add(leg);
      var paw = new THREE.Mesh(new THREE.IcosahedronGeometry(0.055, 0), cream);
      paw.scale.set(1, 0.5, 1.2);
      paw.position.set(side * 0.105, 0.035, 0.2);
      g.add(paw);
      var hind = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), fur);
      hind.scale.set(0.8, 0.9, 1.1);
      hind.position.set(side * 0.17, 0.09, -0.02);
      hind.castShadow = true;
      g.add(hind);
    });

    for (var ti = 0; ti < 6; ti++) {
      var t = ti / 5;
      var seg = new THREE.Mesh(new THREE.IcosahedronGeometry(0.06 - t * 0.012, 0), ti % 2 ? fur : furDark);
      seg.position.set(0.2 + t * 0.17, 0.1 + Math.sin(t * Math.PI * 0.65) * 0.34, -0.16 - t * 0.1);
      seg.castShadow = true;
      g.add(seg);
    }
    for (var si = 0; si < 3; si++) {
      var stripe = new THREE.Mesh(new THREE.IcosahedronGeometry(0.085, 0), furDark);
      stripe.scale.set(1, 0.22, 0.75);
      stripe.position.set(0, 0.36 + si * 0.09, -0.18 + si * 0.02);
      g.add(stripe);
    }
    return g;
  }

  var bubbleTex = canvasTexture(512, 256, function (ctx, w, h) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.97)';
    ctx.strokeStyle = '#d8854d';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(64, 20); ctx.lineTo(448, 20);
    ctx.quadraticCurveTo(482, 20, 482, 54);
    ctx.lineTo(482, 171);
    ctx.quadraticCurveTo(482, 205, 448, 205);
    ctx.lineTo(140, 205); ctx.lineTo(88, 246); ctx.lineTo(126, 205);
    ctx.lineTo(64, 205);
    ctx.quadraticCurveTo(30, 205, 30, 171);
    ctx.lineTo(30, 54);
    ctx.quadraticCurveTo(30, 20, 64, 20);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4a3829';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 108px "Microsoft YaHei", sans-serif';
    ctx.fillText('喵~', w / 2, 114);
  });
  var bubble = new THREE.Sprite(new THREE.SpriteMaterial({
    map: bubbleTex, transparent: true, depthTest: false, depthWrite: false
  }));
  bubble.scale.set(0.82, 0.41, 1);
  bubble.position.set(0.05, 1.13, 0);
  bubble.visible = false;
  bubble.renderOrder = 20;

  var cat = makeCat();
  cat.add(bubble);
  cat.position.copy(CAT_HIDE);
  cat.rotation.y = -0.28;
  cat.visible = false;
  cat.userData.isCat = true;
  cat.userData.info = { title: '小贴士橘猫', desc: '店主养的第一只猫，喜欢躲在小黑板后面打盹。' };
  scene.add(cat);
  interactive.push(cat);

  var catState = { mode: 'hidden', t: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), bubbleT: 0 };
  function jumpCat(to, mode) {
    catState.from.copy(cat.position);
    catState.to.copy(to);
    catState.t = 0;
    catState.mode = mode;
    cat.visible = true;
  }
  function onBoardClick() {
    if (catState.mode === 'hidden') jumpCat(CAT_SPOT, 'jumpOut');
  }
  function onCatClick() {
    if (catState.mode !== 'sitting') return;
    bubble.visible = true;
    catState.bubbleT = 0;
  }

  // ---------- 绿植角：落叶与蝴蝶 ----------
  var fallingLeaves = [];
  var butterflies = [];
  var leafColors = ['#d9a24f', '#b98a3e', '#6f8b55', '#c96f43', '#e0b65f'];
  var butterflyColors = ['#f2b34a', '#e98f6b', '#f0d36b', '#c99ce0'];

  function spawnLeaves() {
    for (var i = 0; i < 14; i++) {
      var leaf = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.075, 0),
        mat(leafColors[Math.floor(Math.random() * leafColors.length)], { flatShading: true })
      );
      leaf.scale.set(1, 0.18, 0.62);
      leaf.position.set(
        tree.position.x + (Math.random() - 0.5) * 1.5,
        1.7 + Math.random() * 1.1,
        tree.position.z + (Math.random() - 0.5) * 1.2
      );
      leaf.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      leaf.castShadow = true;
      scene.add(leaf);
      fallingLeaves.push({
        mesh: leaf,
        vy: -0.25 - Math.random() * 0.4,
        vx: (Math.random() - 0.5) * 0.5,
        vz: (Math.random() - 0.5) * 0.5,
        spin: new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3),
        phase: Math.random() * 6.28,
        age: 0,
        settled: false
      });
    }
    while (fallingLeaves.length > 70) {
      var old = fallingLeaves.shift();
      scene.remove(old.mesh);
      old.mesh.geometry.dispose();
      old.mesh.material.dispose();
    }
  }

  function makeButterfly(color) {
    var g = new THREE.Group();
    var bodyMat = mat('#4a3829', { flatShading: true });
    var wingMat = new THREE.MeshBasicMaterial({ color: color, side: THREE.DoubleSide, transparent: true, opacity: 1 });
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.11, 6), bodyMat);
    body.rotation.x = Math.PI / 2;
    g.add(body);
    var wings = [];
    [-1, 1].forEach(function (side) {
      [-1, 1].forEach(function (front) {
        var pivot = new THREE.Group();
        pivot.position.set(side * 0.01, 0, front * 0.015);
        var wing = new THREE.Mesh(new THREE.CircleGeometry(front > 0 ? 0.075 : 0.055, 7), wingMat);
        wing.position.set(side * (front > 0 ? 0.055 : 0.04), 0, 0);
        wing.scale.set(1.35, 0.85, 1);
        wing.rotation.y = side > 0 ? -0.35 : 0.35;
        pivot.add(wing);
        g.add(pivot);
        wings.push({ pivot: pivot, side: side });
      });
    });
    g.userData.wings = wings;
    g.userData.wingMat = wingMat;
    return g;
  }
  function spawnButterflies() {
    for (var i = 0; i < 5; i++) {
      var b = makeButterfly(butterflyColors[i % butterflyColors.length]);
      var sx = tree.position.x + (Math.random() - 0.5) * 1.2;
      var sy = 1.9 + Math.random() * 0.7;
      var sz = tree.position.z + (Math.random() - 0.5) * 0.9;
      b.position.set(sx, sy, sz);
      b.rotation.y = Math.random() * 6.28;
      scene.add(b);
      butterflies.push({
        group: b,
        age: 0,
        life: 4.5 + Math.random() * 2,
        phase: Math.random() * 6.28,
        speed: 0.7 + Math.random() * 0.5,
        dx: (Math.random() - 0.5) * 0.9,
        dz: (Math.random() - 0.5) * 0.9,
        start: new THREE.Vector3(sx, sy, sz)
      });
    }
    while (butterflies.length > 20) {
      var old = butterflies.shift();
      scene.remove(old.group);
    }
  }
  function onPlantClick() { spawnLeaves(); spawnButterflies(); }

  function updateEffects(dt) {
    if (catState.mode === 'jumpOut' || catState.mode === 'jumpBack') {
      catState.t = Math.min(1, catState.t + dt / 0.72);
      var ct = catState.t;
      var ease = ct < 0.5 ? 2 * ct * ct : 1 - Math.pow(-2 * ct + 2, 2) / 2;
      cat.position.lerpVectors(catState.from, catState.to, ease);
      cat.position.y += Math.sin(ct * Math.PI) * (catState.mode === 'jumpOut' ? 0.72 : 0.6);
      cat.rotation.z = Math.sin(ct * Math.PI * 2) * 0.12;
      if (ct >= 1) {
        cat.position.copy(catState.to);
        cat.rotation.z = 0;
        if (catState.mode === 'jumpOut') catState.mode = 'sitting';
        else { catState.mode = 'hidden'; cat.visible = false; }
      }
    } else if (catState.mode === 'sitting' && bubble.visible) {
      catState.bubbleT += dt;
      var pulse = 1 + Math.sin(catState.bubbleT * 10) * 0.03;
      bubble.scale.set(0.82 * pulse, 0.41 * pulse, 1);
      if (catState.bubbleT > 1.2) {
        bubble.visible = false;
        jumpCat(CAT_HIDE, 'jumpBack');
      }
    }

    for (var li = 0; li < fallingLeaves.length; li++) {
      var lf = fallingLeaves[li];
      if (lf.settled) continue;
      lf.age += dt;
      lf.vy -= dt * 0.32;
      lf.mesh.position.x += (lf.vx + Math.sin(lf.age * 2.6 + lf.phase) * 0.18) * dt;
      lf.mesh.position.z += lf.vz * dt;
      lf.mesh.position.y += lf.vy * dt;
      lf.mesh.rotation.x += lf.spin.x * dt;
      lf.mesh.rotation.y += lf.spin.y * dt;
      lf.mesh.rotation.z += lf.spin.z * dt;
      if (lf.mesh.position.y <= 0.035) {
        lf.mesh.position.y = 0.035;
        lf.mesh.rotation.x = 0;
        lf.mesh.rotation.z = 0;
        lf.settled = true;
      }
    }

    for (var bi = butterflies.length - 1; bi >= 0; bi--) {
      var bf = butterflies[bi];
      bf.age += dt;
      var a = bf.age;
      bf.group.position.set(
        bf.start.x + bf.dx * a + Math.sin(a * bf.speed * 1.5 + bf.phase) * 0.35,
        bf.start.y + Math.sin(a * 2.4 + bf.phase) * 0.16 + a * 0.08,
        bf.start.z + bf.dz * a + Math.cos(a * bf.speed + bf.phase) * 0.35
      );
      bf.group.rotation.y += dt * 0.6;
      var fade = Math.max(0, Math.min(1, (bf.life - a) / 1.2));
      bf.group.userData.wingMat.opacity = fade;
      var wings = bf.group.userData.wings;
      for (var wi = 0; wi < wings.length; wi++) {
        wings[wi].pivot.rotation.z = wings[wi].side * (0.25 + Math.sin(a * 14 + wi * 0.8) * 0.75);
      }
      if (a >= bf.life) {
        scene.remove(bf.group);
        butterflies.splice(bi, 1);
      }
    }
  }

  // 蓝色垃圾桶
  var bin = addCylinder(scene, 0.25, 0.21, 0.62, mat('#5a7f9a'), 3.05, 0.31, 1.45, 16);
  addCylinder(scene, 0.27, 0.27, 0.07, mat('#486b83'), 3.05, 0.63, 1.45, 16);

  // ---------- 相机控制 ----------
  var theta = 0.72, phi = 1.22, zoom = 1;
  var targetTheta = theta, targetPhi = phi, targetZoom = zoom;
  var autoRotate = true;
  var RADIUS = 24;

  function updateCamera() {
    var sp = Math.sin(phi), cp = Math.cos(phi);
    camera.position.set(
      CAM_TARGET.x + RADIUS * sp * Math.sin(theta),
      CAM_TARGET.y + RADIUS * cp,
      CAM_TARGET.z + RADIUS * sp * Math.cos(theta)
    );
    camera.lookAt(CAM_TARGET);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
  }

  function resize() {
    var w = stage.clientWidth || window.innerWidth;
    var h = stage.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    var aspect = w / h;
    camera.left = -FRUSTUM * aspect / 2;
    camera.right = FRUSTUM * aspect / 2;
    camera.top = FRUSTUM / 2;
    camera.bottom = -FRUSTUM / 2;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();
  updateCamera();

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function setAutoRotate(on) {
    autoRotate = on;
    btnRotate.textContent = '自动旋转：' + (on ? '开' : '关');
    btnRotate.classList.toggle('on', on);
  }
  function resetView() {
    targetTheta = 0.72;
    targetPhi = 1.22;
    targetZoom = 1;
  }

  var dragging = false, moved = 0, lastX = 0, lastY = 0;
  var raycaster = new THREE.Raycaster();
  var pointer = new THREE.Vector2();

  function pick(clientX, clientY) {
    var r = canvas.getBoundingClientRect();
    pointer.x = ((clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    var hits = raycaster.intersectObjects(interactive, true);
    for (var i = 0; i < hits.length; i++) {
      var obj = hits[i].object;
      while (obj && !obj.userData.info) obj = obj.parent;
      if (!obj) continue;
      if (obj.userData.isCat && !cat.visible) continue;
      return obj;
    }
    return null;
  }

  function showCard(obj) {
    if (!obj) return;
    cardTitle.textContent = obj.userData.info.title;
    cardDesc.textContent = obj.userData.info.desc;
    card.classList.add('show');
    obj.userData.pop = 1;
  }
  function hideCard() { card.classList.remove('show'); }

  function setMenuOpen(open) {
    if (!menuDialog) return;
    menuDialog.classList.toggle('show', open);
    menuDialog.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open) hideCard();
  }
  function toggleMenu() {
    setMenuOpen(!(menuDialog && menuDialog.classList.contains('show')));
  }
  function hideMenu() { setMenuOpen(false); }
  function menuOpen() { return !!(menuDialog && menuDialog.classList.contains('show')); }

  canvas.addEventListener('pointerdown', function (e) {
    dragging = true;
    moved = 0;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    setAutoRotate(false);
    canvas.style.cursor = 'grabbing';
    tooltip.classList.remove('show');
  });

  canvas.addEventListener('pointermove', function (e) {
    if (dragging) {
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      targetTheta -= dx * 0.006;
      targetPhi = clamp(targetPhi - dy * 0.005, 0.45, 1.32);
      lastX = e.clientX;
      lastY = e.clientY;
      return;
    }
    var obj = pick(e.clientX, e.clientY);
    if (obj) {
      tooltip.textContent = obj.userData.isDoor ? (doorTarget ? '点击关门' : '点击开门')
        : obj.userData.isCat ? '点击摸摸小猫'
        : obj.userData.isWindow ? (menuOpen() ? '点击收起今日菜单' : '点击打开今日菜单')
        : obj.userData.isBoard ? '点击看看小黑板后的惊喜'
        : obj.userData.isPlantCorner ? '点击摇一摇绿植'
        : obj.userData.info.title;
      tooltip.style.left = e.clientX + 'px';
      tooltip.style.top = e.clientY + 'px';
      tooltip.classList.add('show');
      canvas.style.cursor = 'pointer';
    } else {
      tooltip.classList.remove('show');
      canvas.style.cursor = 'grab';
    }
  });

  canvas.addEventListener('pointerup', function (e) {
    if (dragging && moved < 6) {
      var obj = pick(e.clientX, e.clientY);
      var editing = window.SHOP_EDITOR && window.SHOP_EDITOR.isEditing && window.SHOP_EDITOR.isEditing();
      if (obj && obj.userData.isDoor && !editing) {
        doorTarget = doorTarget > 0.5 ? 0 : 1;
        doorGroup.userData.info.desc = doorTarget
          ? '门已经打开了：能看到店内的柜台、面包架和吊灯。再点一次就能关门。'
          : '点击这扇门就能推门进去，看看店里的柜台和面包架。再点一次可以关门。';
      }
      if (obj && obj.userData.isBoard && !editing) onBoardClick();
      if (obj && obj.userData.isPlantCorner && !editing) onPlantClick();
      if (obj && obj.userData.isWindow && !editing) {
        toggleMenu();
      } else if (obj && obj.userData.isCat && !editing) {
        onCatClick();
        hideCard();
      } else {
        showCard(obj);
      }
    }
    dragging = false;
    canvas.style.cursor = 'grab';
  });
  canvas.addEventListener('pointercancel', function () { dragging = false; });
  canvas.addEventListener('pointerleave', function () { tooltip.classList.remove('show'); });

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    targetZoom = clamp(targetZoom * (e.deltaY > 0 ? 0.9 : 1.11), 0.55, 2.6);
  }, { passive: false });

  btnDay.addEventListener('click', function () {
    night = !night;
    btnDay.textContent = night ? '切换到白天' : '切换到夜晚';
  });
  btnRotate.addEventListener('click', function () { setAutoRotate(!autoRotate); });
  btnReset.addEventListener('click', resetView);
  document.getElementById('card-close').addEventListener('click', hideCard);
  if (document.getElementById('menu-close')) {
    document.getElementById('menu-close').addEventListener('click', hideMenu);
  }

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { hideCard(); hideMenu(); }
    if (e.key === 'r' || e.key === 'R') resetView();
    if (e.code === 'Space') { e.preventDefault(); setAutoRotate(!autoRotate); }
  });

  // ---------- 对外接口（供场景编辑器使用） ----------
  window.SHOP_SCENE = {
    scene: scene,
    camera: camera,
    renderer: renderer,
    canvas: canvas,
    stage: stage,
    target: CAM_TARGET,
    setAutoRotate: setAutoRotate,
    triggerBoardCat: onBoardClick,
    triggerCatMeow: onCatClick,
    triggerPlantEffects: onPlantClick,
    stepEffects: updateEffects,
    catStatus: function () { return catState.mode; },
    toggleMenu: toggleMenu,
    hideMenu: hideMenu,
    menuOpen: menuOpen,
    effectCounts: function () {
      return {
        leaves: fallingLeaves.length,
        butterflies: butterflies.length,
        bubble: bubble.visible
      };
    }
  };

  // ---------- 昼夜与动画 ----------
  var night = false;
  var clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);
    var k = 1 - Math.pow(0.001, dt);

    if (autoRotate && !dragging) targetTheta += dt * 0.11;
    theta += (targetTheta - theta) * k;
    phi += (targetPhi - phi) * k;
    zoom += (targetZoom - zoom) * k;
    updateCamera();

    doorOpen += (doorTarget - doorOpen) * k * 0.55;
    doorPivot.rotation.y = doorOpen * -1.45;
    interiorLight.intensity += ((night ? 4.6 : 3.8) - interiorLight.intensity) * k;

    scene.background.lerp(night ? NIGHT_BG : DAY_BG, k * 0.7);
    hemi.intensity += ((night ? 0.45 : 1.55) - hemi.intensity) * k;
    sun.intensity += ((night ? 0.3 : 2.05) - sun.intensity) * k;
    fill.intensity += ((night ? 0.18 : 0.4) - fill.intensity) * k;
    shopLight.intensity += ((night ? 8 : 0) - shopLight.intensity) * k;
    for (var gi = 0; gi < glowMats.length; gi++) {
      var gm = glowMats[gi];
      gm.emissiveIntensity += ((night ? 0.85 : 0) - gm.emissiveIntensity) * k;
    }

    ice.rotation.y += dt * 0.18;
    updateEffects(dt);
    for (var ii = 0; ii < interactive.length; ii++) {
      var g = interactive[ii];
      if (g.userData.pop > 0 && !g.userData.isDoor && !g.userData.isCat) {
        g.userData.pop = Math.max(0, g.userData.pop - dt * 1.5);
        var s = 1 + Math.sin(g.userData.pop * Math.PI * 4) * 0.045 * g.userData.pop;
        g.scale.setScalar(s);
      }
    }

    renderer.render(scene, camera);
  }

  animate();
  requestAnimationFrame(function () {
    loading.classList.add('hide');
    var hint = document.getElementById('hint');
    setTimeout(function () { hint.style.opacity = '0.55'; }, 6000);
  });
})();
