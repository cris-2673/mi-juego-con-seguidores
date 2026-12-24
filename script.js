/* =====================================================================
   BOSQUE 4x4 · Rally de la Montaña Infinita
   Juego 3D con Three.js — pista larguísima, bordes rojos, 2 vueltas
   ===================================================================== */
(function () {
  'use strict';

  // ---------- Utilidades ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const randRange = (a, b) => a + Math.random() * (b - a);

  // Generador pseudoaleatorio determinista para el terreno y la vegetación
  function mulberry32(seed) {
    return function () {
      let t = (seed += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rng = mulberry32(20261223);
  const rr = (a, b) => a + rng() * (b - a);

  const isTouchDevice = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;

  // ---------- Escena / Renderer ----------
  const container = document.getElementById('game-container');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouchDevice ? 1.25 : 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const FOG_COLOR = 0x9db7a6;
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.00165);

  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.4, 3600);
  camera.position.set(0, 20, 30);

  // Cielo con degradado
  (function buildSky() {
    const geo = new THREE.SphereGeometry(2800, 32, 20);
    const pos = geo.attributes.position;
    const colors = [];
    const top = new THREE.Color(0x4d86bd);
    const mid = new THREE.Color(0x9dc3d6);
    const horizon = new THREE.Color(0xd7e2d3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = clamp(pos.getY(i) / 2800, -0.2, 1);
      if (h < 0.12) c.copy(horizon).lerp(mid, smoothstep(-0.05, 0.12, h));
      else c.copy(mid).lerp(top, smoothstep(0.12, 0.85, h));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -100;
    scene.add(sky);
    scene.userData.sky = sky;
  })();

  const hemi = new THREE.HemisphereLight(0xdcecff, 0x3b4a30, 0.85);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0x8fa38c, 0.28);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xfff2d4, 1.55);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isTouchDevice ? 512 : 1024, isTouchDevice ? 512 : 1024);
  sun.shadow.camera.left = -95;
  sun.shadow.camera.right = 95;
  sun.shadow.camera.top = 95;
  sun.shadow.camera.bottom = -95;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 420;
  sun.shadow.bias = -0.0007;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  // ---------- Generación de la pista (circuito cerrado muy largo y sinuoso) ----------
  const ROAD_HALF = 8.2;      // ancho total de la pista ~16.4
  const CURB_W = 1.5;
  const TRACK_N = 1200;       // muestras del circuito
  const TOTAL_LAPS = 2;
  const TRACK_SIZE = 2400;    // extensión del terreno

  function trackRadius(t) {
    return 620
      + 115 * Math.sin(3 * t + 0.4)
      + 78 * Math.sin(7 * t + 1.7)
      + 42 * Math.sin(11 * t + 0.2)
      + 20 * Math.sin(17 * t + 2.4);
  }
  function trackElevation(t) {
    return 28 * Math.sin(2 * t - 0.6)
      + 15 * Math.sin(5 * t + 1.1)
      + 6 * Math.sin(9 * t + 2.2)
      + 2 * Math.sin(14 * t);
  }

  const ctrl = [];
  const CTRL_N = 260;
  for (let i = 0; i < CTRL_N; i++) {
    const t = (i / CTRL_N) * Math.PI * 2;
    const r = trackRadius(t);
    ctrl.push(new THREE.Vector3(r * Math.cos(t), trackElevation(t), r * Math.sin(t)));
  }
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal', 0.5);
  const spaced = curve.getSpacedPoints(TRACK_N); // TRACK_N + 1, el último = primero

  const trackPts = [];
  const trackTan = [];
  const trackRight = [];
  const trackCum = [];
  let trackLength = 0;
  for (let i = 0; i < TRACK_N; i++) {
    trackPts.push(spaced[i]);
    if (i > 0) trackLength += spaced[i].distanceTo(spaced[i - 1]);
    trackCum.push(trackLength);
  }
  trackLength += spaced[TRACK_N].distanceTo(spaced[TRACK_N - 1]);
  for (let i = 0; i < TRACK_N; i++) {
    const a = trackPts[(i - 1 + TRACK_N) % TRACK_N];
    const b = trackPts[(i + 1) % TRACK_N];
    const tan = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
    trackTan.push(tan);
    // derecha = adelante × arriba
    trackRight.push(new THREE.Vector3(-tan.z, 0, tan.x).normalize());
  }

  // Búsqueda rápida del punto más cercano del circuito (con pista opcional)
  function nearestTrack(x, z, hint) {
    let best = -1, bestD2 = Infinity;
    if (hint !== undefined && hint >= 0) {
      for (let k = -75; k <= 75; k += 2) {
        const i = (hint + k + TRACK_N * 4) % TRACK_N;
        const p = trackPts[i];
        const d2 = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
        if (d2 < bestD2) { bestD2 = d2; best = i; }
      }
      if (bestD2 < 9000) {
        for (let k = -3; k <= 3; k++) {
          const i = (best + k + TRACK_N) % TRACK_N;
          const p = trackPts[i];
          const d2 = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
          if (d2 < bestD2) { bestD2 = d2; best = i; }
        }
        return { index: best, dist: Math.sqrt(bestD2) };
      }
    }
    // Búsqueda global: gruesa + refinamiento
    bestD2 = Infinity;
    for (let i = 0; i < TRACK_N; i += 4) {
      const p = trackPts[i];
      const d2 = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    const center = best;
    for (let k = -5; k <= 5; k++) {
      const i = (center + k + TRACK_N) % TRACK_N;
      const p = trackPts[i];
      const d2 = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    return { index: best, dist: Math.sqrt(bestD2) };
  }

  // ---------- Terreno continuo (se funde suavemente con la pista) ----------
  function baseHills(x, z) {
    return 12 * Math.sin(x * 0.0058) * Math.cos(z * 0.0052)
      + 7.5 * Math.sin(x * 0.0125 + z * 0.009)
      + 4.2 * Math.cos(x * 0.021 - z * 0.017)
      + 2.3 * Math.sin((x + z) * 0.036);
  }
  function terrainHeight(x, z) {
    const nt = nearestTrack(x, z);
    const ty = trackPts[nt.index].y;
    const blend = smoothstep(15, 78, nt.dist);
    const near = ty - 0.55;                       // justo por debajo del asfalto
    const far = ty * 0.5 + baseHills(x, z);       // colinas y valles del bosque
    return lerp(near, far, blend);
  }
  function drivingHeight(x, z, hint) {
    const nt = nearestTrack(x, z, hint);
    const ty = trackPts[nt.index].y;
    if (nt.dist <= ROAD_HALF + CURB_W + 0.6) return ty + 0.18;
    return terrainHeight(x, z);
  }

  // Textura procedural del suelo del bosque
  function makeGroundTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#435b36';
    ctx.fillRect(0, 0, 512, 512);
    const r = mulberry32(77);
    for (let i = 0; i < 9000; i++) {
      const x = r() * 512, y = r() * 512, s = 1 + r() * 6;
      const v = r();
      ctx.fillStyle = v < 0.45 ? 'rgba(62,88,45,0.55)'
        : v < 0.75 ? 'rgba(92,104,55,0.45)'
        : v < 0.92 ? 'rgba(74,59,40,0.5)' : 'rgba(115,128,72,0.4)';
      ctx.beginPath();
      ctx.ellipse(x, y, s, s * (0.5 + r() * 0.8), r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(48, 48);
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  const TERRAIN_SEG = 220;
  (function buildTerrain() {
    const geo = new THREE.PlaneGeometry(TRACK_SIZE, TRACK_SIZE, TERRAIN_SEG, TERRAIN_SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = terrainHeight(x, z);
      pos.setY(i, h);
      const nt = nearestTrack(x, z);
      const roadSide = 1 - smoothstep(12, 32, nt.dist);
      // Suelo más oscuro y tierra cerca del borde de la pista
      c.setRGB(
        lerp(0.88, 0.74, roadSide),
        lerp(0.95, 0.66, roadSide),
        lerp(0.84, 0.56, roadSide)
      );
      const shade = 0.92 + 0.12 * Math.sin(x * 0.03 + z * 0.025);
      cols[i * 3] = c.r * shade;
      cols[i * 3 + 1] = c.g * shade;
      cols[i * 3 + 2] = c.b * shade;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: makeGroundTexture(),
      vertexColors: true,
      roughness: 0.98,
      metalness: 0
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    scene.add(mesh);
  })();

  // ---------- Asfalto + bordes rojos ----------
  function makeRoadTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#3d403c';
    ctx.fillRect(0, 0, 256, 512);
    const r = mulberry32(404);
    for (let i = 0; i < 5500; i++) {
      const x = r() * 256, y = r() * 512, s = 0.7 + r() * 2.2;
      const v = r();
      ctx.fillStyle = v < 0.5 ? 'rgba(28,30,28,0.45)'
        : v < 0.85 ? 'rgba(85,84,76,0.35)' : 'rgba(115,105,88,0.28)';
      ctx.fillRect(x, y, s, s);
    }
    // Huellas de neumáticos
    ctx.fillStyle = 'rgba(25,26,24,0.18)';
    ctx.fillRect(62, 0, 34, 512);
    ctx.fillRect(160, 0, 34, 512);
    // Líneas blancas junto a los bordes rojos
    ctx.fillStyle = 'rgba(240,240,232,0.85)';
    ctx.fillRect(9, 0, 5, 512);
    ctx.fillRect(242, 0, 5, 512);
    // Línea central discontinua amarilla
    ctx.fillStyle = 'rgba(245,198,68,0.85)';
    for (let y = 10; y < 512; y += 96) ctx.fillRect(125, y, 6, 52);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  (function buildRoad() {
    // Superficie de la pista
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i <= TRACK_N; i++) {
      const k = i % TRACK_N;
      const p = trackPts[k], r = trackRight[k];
      const y = p.y + 0.18;
      positions.push(p.x - r.x * ROAD_HALF, y, p.z - r.z * ROAD_HALF);
      positions.push(p.x + r.x * ROAD_HALF, y, p.z + r.z * ROAD_HALF);
      const v = (i === TRACK_N ? trackLength : trackCum[k]) / 26;
      uvs.push(0, v, 1, v);
      if (i < TRACK_N) {
        const a = i * 2, b = a + 1, cc = a + 2, d = a + 3;
        indices.push(a, b, cc, b, d, cc);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const road = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: makeRoadTexture(), roughness: 0.92, metalness: 0.02
    }));
    road.receiveShadow = true;
    scene.add(road);

    // Bordes rojos elevados a ambos lados (perfil tipo cordillo)
    for (const side of [-1, 1]) {
      const pos = [], col = [], idx = [];
      const bright = new THREE.Color(0xe5241d);
      const dark = new THREE.Color(0xb61815);
      const profile = [
        [ROAD_HALF - 0.05, 0.10],
        [ROAD_HALF + 0.25, 0.92],
        [ROAD_HALF + 1.25, 0.92],
        [ROAD_HALF + 1.55, 0.05]
      ];
      for (let i = 0; i <= TRACK_N; i++) {
        const k = i % TRACK_N;
        const p = trackPts[k], r = trackRight[k];
        const c = (Math.floor(trackCum[k] / 11) % 2 === 0) ? bright : dark;
        for (let j = 0; j < 4; j++) {
          const off = side * profile[j][0];
          pos.push(p.x + r.x * off, p.y + profile[j][1], p.z + r.z * off);
          col.push(c.r, c.g, c.b);
        }
        if (i < TRACK_N) {
          for (let j = 0; j < 3; j++) {
            const a = i * 4 + j, b = a + 1, cc = a + 4, d = a + 5;
            idx.push(a, b, cc, b, d, cc);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.7, side: THREE.DoubleSide
      }));
      m.receiveShadow = true;
      m.castShadow = true;
      scene.add(m);
    }

    // Postes reflectantes rojo/blanco junto a los bordes
    const postGeo = new THREE.CylinderGeometry(0.16, 0.2, 1.5, 6);
    postGeo.translate(0, 0.75, 0);
    const postCount = Math.floor(trackLength / 20) * 2;
    const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ roughness: 0.6 }), postCount);
    const dummy = new THREE.Object3D();
    const white = new THREE.Color(0xf5f2e8), red = new THREE.Color(0xe5241d);
    let pi = 0;
    for (let d = 0; d < trackLength - 20 && pi < postCount; d += 20) {
      // distancia acumulada -> índice
      let idx = 0;
      while (idx < TRACK_N - 1 && trackCum[idx] < d) idx++;
      const p = trackPts[idx], r = trackRight[idx];
      for (const side of [-1, 1]) {
        const off = side * (ROAD_HALF + 2.0);
        dummy.position.set(p.x + r.x * off, p.y - 0.05, p.z + r.z * off);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        posts.setMatrixAt(pi, dummy.matrix);
        posts.setColorAt(pi, (Math.floor(d / 20) % 2 === 0) ? red : white);
        pi++;
      }
    }
    posts.count = pi;
    posts.instanceMatrix.needsUpdate = true;
    if (posts.instanceColor) posts.instanceColor.needsUpdate = true;
    scene.add(posts);

    // Línea de inicio / meta + arco
    const startP = trackPts[0], startR = trackRight[0], startT = trackTan[0];
    const checkCanvas = document.createElement('canvas');
    checkCanvas.width = 256; checkCanvas.height = 64;
    const ctx = checkCanvas.getContext('2d');
    for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#1c1c1c';
      ctx.fillRect(x * 16, y * 16, 16, 16);
    }
    const checkTex = new THREE.CanvasTexture(checkCanvas);
    checkTex.encoding = THREE.sRGBEncoding;
    const lineGeo = new THREE.PlaneGeometry(ROAD_HALF * 2, 3.2);
    lineGeo.rotateX(-Math.PI / 2);
    const line = new THREE.Mesh(lineGeo, new THREE.MeshBasicMaterial({ map: checkTex }));
    line.position.set(startP.x, startP.y + 0.22, startP.z);
    line.rotation.y = Math.atan2(-startT.x, -startT.z);
    scene.add(line);

    // Arco de inicio
    const arch = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe5241d, roughness: 0.6 });
    for (const s of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.9, 9.5, 0.9), postMat);
      col.position.set(s * (ROAD_HALF + 1.4), 4.75, 0);
      col.castShadow = true;
      arch.add(col);
    }
    const bannerCanvas = document.createElement('canvas');
    bannerCanvas.width = 512; bannerCanvas.height = 96;
    const bctx = bannerCanvas.getContext('2d');
    bctx.fillStyle = '#181e19'; bctx.fillRect(0, 0, 512, 96);
    bctx.fillStyle = '#e5241d'; bctx.fillRect(0, 0, 512, 10); bctx.fillRect(0, 86, 512, 10);
    bctx.fillStyle = '#fff'; bctx.font = 'bold 48px Segoe UI, Arial';
    bctx.textAlign = 'center'; bctx.textBaseline = 'middle';
    bctx.fillText('INICIO  ·  META', 256, 50);
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(ROAD_HALF * 2 + 3.6, 2.1, 0.4),
      new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(bannerCanvas), roughness: 0.7 })
    );
    banner.position.set(0, 8.6, 0);
    banner.castShadow = true;
    arch.add(banner);
    arch.position.set(startP.x, startP.y + 0.15, startP.z);
    arch.rotation.y = Math.atan2(-startT.x, -startT.z);
    scene.add(arch);
  })();

  // ---------- Utilidades de geometría para el bosque ----------
  function mergeParts(parts) {
    const positions = [], normals = [], colors = [];
    const m4 = new THREE.Matrix4();
    for (const part of parts) {
      const g = part.geo.clone();
      if (part.pos || part.rot || part.scale) {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(
          part.rot ? part.rot[0] : 0, part.rot ? part.rot[1] : 0, part.rot ? part.rot[2] : 0
        ));
        m4.compose(
          new THREE.Vector3(part.pos ? part.pos[0] : 0, part.pos ? part.pos[1] : 0, part.pos ? part.pos[2] : 0),
          q,
          new THREE.Vector3(part.scale ? part.scale[0] : 1, part.scale ? part.scale[1] : 1, part.scale ? part.scale[2] : 1)
        );
        g.applyMatrix4(m4);
      }
      const flat = g.index ? g.toNonIndexed() : g;
      const pa = flat.attributes.position, na = flat.attributes.normal;
      const col = new THREE.Color(part.color);
      for (let i = 0; i < pa.count; i++) {
        const shade = 0.9 + 0.18 * Math.abs(Math.sin(i * 1.73 + pa.getY(i) * 0.8));
        positions.push(pa.getX(i), pa.getY(i), pa.getZ(i));
        normals.push(na.getX(i), na.getY(i), na.getZ(i));
        colors.push(col.r * shade, col.g * shade, col.b * shade);
      }
      flat.dispose();
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    out.computeBoundingSphere();
    return out;
  }

  function instanced(geo, count, castShadow) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = !!castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }

  // Prefabs de árboles (6 tipos distintos)
  function buildTreePrefabs() {
    const trunk = (h, r1, r2, color) => ({
      geo: new THREE.CylinderGeometry(r1, r2, h, 7), pos: [0, h / 2, 0], color
    });
    const cone = (h, r, y, color) => ({
      geo: new THREE.ConeGeometry(r, h, 8), pos: [0, y, 0], color
    });
    const blob = (r, x, y, z, color) => ({
      geo: new THREE.IcosahedronGeometry(r, 1), pos: [x, y, z], color
    });
    const branch = (len, r, pos, rot, color) => ({
      geo: new THREE.CylinderGeometry(r * 0.45, r, len, 5), pos, rot, color
    });

    const pines = [
      mergeParts([
        trunk(7.5, 0.32, 0.55, 0x5a3d28),
        cone(6.2, 3.5, 6.6, 0x1e4b2c),
        cone(5.6, 2.9, 10.0, 0x245833),
        cone(4.8, 2.2, 13.2, 0x2a6439),
        cone(3.6, 1.4, 16.1, 0x31703f)
      ]),
      mergeParts([
        trunk(9.5, 0.26, 0.42, 0x4c3626),
        cone(6.8, 2.6, 8.2, 0x183e26),
        cone(6.2, 2.1, 11.9, 0x1e4b2d),
        cone(5.2, 1.5, 15.2, 0x255732),
        cone(3.8, 0.9, 18.0, 0x2c643a)
      ]),
      mergeParts([
        trunk(6.0, 0.4, 0.65, 0x62432c),
        cone(5.0, 3.8, 5.8, 0x285533),
        cone(4.6, 3.0, 8.8, 0x2f623a),
        cone(3.8, 2.0, 11.6, 0x387242)
      ])
    ];
    const oaks = [
      mergeParts([
        trunk(6.5, 0.55, 0.9, 0x5c3f2a),
        branch(4.2, 0.32, [-1.3, 6.6, 0.3], [0, 0, 0.65], 0x5c3f2a),
        branch(3.8, 0.3, [1.4, 6.8, -0.4], [0, 0, -0.6], 0x5c3f2a),
        blob(3.2, 0, 9.4, 0, 0x3d6d33),
        blob(2.5, -2.4, 8.4, 0.6, 0x4a7b39),
        blob(2.4, 2.5, 8.7, -0.5, 0x56863f),
        blob(2.0, 0.4, 11.6, 0.8, 0x639244),
        blob(1.9, -0.8, 10.4, -1.8, 0x35632e)
      ]),
      mergeParts([
        trunk(5.8, 0.45, 0.75, 0x64452e),
        blob(2.7, 0, 8.0, 0, 0x7d8435),
        blob(2.2, -2.0, 7.2, 0.8, 0x9b7a32),
        blob(2.1, 2.1, 7.5, -0.6, 0x8f8e38),
        blob(1.8, 0.3, 10.2, -0.3, 0xa68b3a)
      ])
    ];
    const birch = mergeParts([
      trunk(9.0, 0.24, 0.34, 0xddd8c5),
      { geo: new THREE.CylinderGeometry(0.33, 0.35, 0.22, 7), pos: [0, 2.2, 0], color: 0x3a3732 },
      { geo: new THREE.CylinderGeometry(0.30, 0.32, 0.18, 7), pos: [0, 4.6, 0], color: 0x3a3732 },
      { geo: new THREE.CylinderGeometry(0.27, 0.29, 0.16, 7), pos: [0, 6.8, 0], color: 0x3a3732 },
      blob(1.9, 0, 9.6, 0, 0x74a048),
      blob(1.5, -1.3, 8.7, 0.6, 0x88b255),
      blob(1.4, 1.4, 9.0, -0.5, 0x679442)
    ]);
    const snag = mergeParts([
      trunk(8.5, 0.15, 0.6, 0x6d5b48),
      branch(4.5, 0.28, [-1.2, 6.4, 0], [0, 0, 0.8], 0x6d5b48),
      branch(3.8, 0.24, [1.1, 7.6, 0.4], [0.2, 0, -0.75], 0x6d5b48),
      branch(2.6, 0.18, [0.1, 5.2, -1.0], [-0.7, 0, 0.1], 0x6d5b48)
    ]);
    return [...pines, ...oaks, birch, snag];
  }

  function buildBushPrefabs() {
    return [
      mergeParts([
        { geo: new THREE.IcosahedronGeometry(1.15, 1), pos: [0, 0.85, 0], color: 0x355e2b },
        { geo: new THREE.IcosahedronGeometry(0.9, 1), pos: [-0.9, 0.65, 0.35], color: 0x406c32 },
        { geo: new THREE.IcosahedronGeometry(0.85, 1), pos: [0.9, 0.7, -0.3], color: 0x4b7838 }
      ]),
      mergeParts([
        { geo: new THREE.IcosahedronGeometry(0.95, 1), pos: [0, 0.75, 0], color: 0x4c7432 },
        { geo: new THREE.IcosahedronGeometry(0.75, 1), pos: [0.65, 0.55, 0.6], color: 0x5d853a },
        { geo: new THREE.IcosahedronGeometry(0.7, 1), pos: [-0.6, 0.6, -0.5], color: 0x3f672a },
        { geo: new THREE.IcosahedronGeometry(0.6, 1), pos: [0.2, 1.25, -0.2], color: 0x689441 }
      ]),
      mergeParts([
        { geo: new THREE.ConeGeometry(0.42, 1.9, 5), pos: [0, 0.95, 0], rot: [0.18, 0, 0.15], color: 0x397039 },
        { geo: new THREE.ConeGeometry(0.38, 1.7, 5), pos: [0.45, 0.85, 0.25], rot: [-0.2, 0.6, -0.25], color: 0x46843e },
        { geo: new THREE.ConeGeometry(0.36, 1.65, 5), pos: [-0.45, 0.8, -0.2], rot: [0.15, 1.2, 0.3], color: 0x356636 },
        { geo: new THREE.ConeGeometry(0.34, 1.5, 5), pos: [0.1, 0.75, -0.5], rot: [-0.3, 2.0, 0.1], color: 0x529043 }
      ])
    ];
  }

  function buildRockPrefabs() {
    function craggy(r, seed, color) {
      const g = new THREE.IcosahedronGeometry(r, 1);
      const p = g.attributes.position;
      const rnd = mulberry32(seed);
      for (let i = 0; i < p.count; i++) {
        const k = 0.76 + rnd() * 0.44;
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.72, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      return { geo: g, pos: [0, r * 0.32, 0], color };
    }
    return [
      mergeParts([craggy(1.6, 11, 0x7e827c), craggy(0.8, 12, 0x6f746e)]),
      mergeParts([craggy(1.4, 21, 0x8c8070), craggy(0.9, 22, 0x786d5f)]),
      mergeParts([craggy(1.5, 31, 0x707d6d), craggy(0.7, 32, 0x7e8a77)])
    ];
  }

  // ---------- Poblar el bosque ----------
  const obstacles = []; // {x,z,r} árboles y rocas grandes
  const OBST_CELL = 36;
  const obstacleGrid = new Map();
  function addObstacle(x, z, r) {
    obstacles.push({ x, z, r });
    const key = Math.floor(x / OBST_CELL) + ',' + Math.floor(z / OBST_CELL);
    if (!obstacleGrid.has(key)) obstacleGrid.set(key, []);
    obstacleGrid.get(key).push({ x, z, r });
  }

  function nearTrackPoint(minOff, maxOff) {
    const idx = Math.floor(rng() * TRACK_N);
    const p = trackPts[idx], r = trackRight[idx];
    const side = rng() < 0.5 ? -1 : 1;
    const off = minOff + rng() * (maxOff - minOff);
    return { x: p.x + r.x * side * off, z: p.z + r.z * side * off };
  }

  const treeMeshes = [], bushMeshes = [], rockMeshes = [];
  let grassMesh = null;
  (function buildForest() {
    const treeGeo = buildTreePrefabs();
    const bushGeo = buildBushPrefabs();
    const rockGeo = buildRockPrefabs();
    const treeCounts = [460, 380, 330, 360, 170, 130]; // 1830 árboles de 6 tipos
    const bushCounts = [1050, 1050, 900];             // 3000 arbustos
    const rockCounts = [280, 260, 240];               // 780 piedras

    const groups = [
      { geos: treeGeo, counts: treeCounts, meshes: treeMeshes, minClear: 14.5, kind: 'tree' },
      { geos: bushGeo, counts: bushCounts, meshes: bushMeshes, minClear: 11.0, kind: 'bush' },
      { geos: rockGeo, counts: rockCounts, meshes: rockMeshes, minClear: 11.5, kind: 'rock' }
    ];

    // Huella de ocupación para evitar árboles amontonados
    const treeCells = new Set();
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    for (const group of groups) {
      for (let gi = 0; gi < group.geos.length; gi++) {
        const count = group.counts[gi];
        const mesh = instanced(group.geos[gi], count, group.kind !== 'bush');
        let placed = 0, attempts = 0;
        while (placed < count && attempts < count * 35) {
          attempts++;
          let x, z;
          const near = rng() < (group.kind === 'tree' ? 0.72 : 0.6);
          if (near) {
            const q = nearTrackPoint(group.minClear + 1.5, group.kind === 'tree' ? 170 : 105);
            x = q.x; z = q.z;
          } else {
            x = rr(-1130, 1130); z = rr(-1130, 1130);
          }
          if (Math.abs(x) > 1150 || Math.abs(z) > 1150) continue;
          const nt = nearestTrack(x, z);
          if (nt.dist < group.minClear) continue;
          if (group.kind === 'tree') {
            const cell = Math.floor(x / 11) + ',' + Math.floor(z / 11);
            if (treeCells.has(cell)) continue;
            treeCells.add(cell);
          }
          const y = terrainHeight(x, z);
          const scale = group.kind === 'tree' ? rr(0.72, 1.48)
            : group.kind === 'bush' ? rr(0.7, 1.75) : rr(0.5, 2.4);
          dummy.position.set(x, y - (group.kind === 'bush' ? 0.15 : 0.35), z);
          dummy.rotation.set(
            group.kind === 'rock' ? rr(-0.15, 0.15) : rr(-0.035, 0.035),
            rng() * Math.PI * 2,
            group.kind === 'rock' ? rr(-0.15, 0.15) : rr(-0.035, 0.035)
          );
          dummy.scale.set(scale * rr(0.9, 1.12), scale * rr(0.9, 1.15), scale * rr(0.9, 1.12));
          dummy.updateMatrix();
          mesh.setMatrixAt(placed, dummy.matrix);
          const shade = rr(0.84, 1.12);
          tint.setRGB(shade, shade * rr(0.96, 1.04), shade * rr(0.9, 1.02));
          mesh.setColorAt(placed, tint);

          if (group.kind === 'tree') addObstacle(x, z, 0.55 * scale);
          else if (group.kind === 'rock' && scale > 1.25) addObstacle(x, z, 0.95 * scale);
          placed++;
        }
        mesh.count = placed;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        scene.add(mesh);
        group.meshes.push(mesh);
      }
    }

    // Matas de hierba / helechos pequeños para dar textura al suelo
    const grassGeo = mergeParts([
      { geo: new THREE.ConeGeometry(0.18, 1.1, 4), pos: [0, 0.55, 0], rot: [0.12, 0, 0.18], color: 0x567f3b },
      { geo: new THREE.ConeGeometry(0.16, 0.95, 4), pos: [0.25, 0.47, 0.15], rot: [-0.15, 1.0, -0.2], color: 0x679044 },
      { geo: new THREE.ConeGeometry(0.15, 0.9, 4), pos: [-0.22, 0.45, -0.1], rot: [0.18, 2.1, 0.15], color: 0x456e33 }
    ]);
    const GRASS_N = 3200;
    grassMesh = instanced(grassGeo, GRASS_N, false);
    let gp = 0;
    for (let a = 0; a < GRASS_N * 4 && gp < GRASS_N; a++) {
      const q = nearTrackPoint(10.5, 130);
      const x = q.x, z = q.z;
      if (nearestTrack(x, z).dist < 10.5) continue;
      const s = rr(0.6, 1.6);
      dummy.position.set(x, terrainHeight(x, z) - 0.05, z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(s, s * rr(0.8, 1.3), s);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(gp, dummy.matrix);
      gp++;
    }
    grassMesh.count = gp;
    grassMesh.instanceMatrix.needsUpdate = true;
    scene.add(grassMesh);

    // Troncos caídos
    const logGeo = mergeParts([
      { geo: new THREE.CylinderGeometry(0.42, 0.52, 5.5, 7), pos: [0, 0.45, 0], rot: [0, 0, Math.PI / 2], color: 0x5b4733 },
      { geo: new THREE.BoxGeometry(3.2, 0.12, 0.45), pos: [-0.4, 0.9, 0], color: 0x4e6b38 }
    ]);
    const logs = instanced(logGeo, 80, true);
    let lp = 0;
    for (let a = 0; a < 400 && lp < 80; a++) {
      const q = nearTrackPoint(16, 130);
      if (nearestTrack(q.x, q.z).dist < 15) continue;
      dummy.position.set(q.x, terrainHeight(q.x, q.z) - 0.1, q.z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      const s = rr(0.7, 1.25);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      logs.setMatrixAt(lp, dummy.matrix);
      lp++;
    }
    logs.count = lp;
    logs.instanceMatrix.needsUpdate = true;
    scene.add(logs);
  })();

  // ---------- Camioneta 4x4 ----------
  function buildTruck() {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const paint = new THREE.MeshStandardMaterial({ color: 0x2e76a8, roughness: 0.42, metalness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23282b, roughness: 0.75, metalness: 0.2 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xc8d0d4, roughness: 0.25, metalness: 0.85 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x16262e, roughness: 0.15, metalness: 0.5 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.95 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xcfd5d8, roughness: 0.3, metalness: 0.8 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xffb246, emissive: 0x402100, roughness: 0.4 });

    function box(w, h, d, x, y, z, mat) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      body.add(m);
      return m;
    }

    // Chasis y carrocería (el frente apunta a -Z)
    box(2.9, 0.55, 7.2, 0, 1.05, 0, dark);            // bastidor
    box(3.0, 0.85, 7.0, 0, 1.55, 0, paint);            // carrocería baja
    box(2.95, 0.75, 2.7, 0, 2.25, -2.05, paint);       // capó
    box(2.9, 1.05, 2.45, 0, 2.45, 0.75, paint);        // cabina
    box(2.7, 0.75, 2.35, 0, 3.25, 0.75, paint);        // techo
    // Parabrisas y ventanas
    box(2.55, 0.85, 0.12, 0, 2.75, -0.5, glass);
    box(2.55, 0.75, 0.12, 0, 2.8, 2.0, glass);
    box(0.1, 0.75, 1.9, -1.47, 2.8, 0.75, glass);
    box(0.1, 0.75, 1.9, 1.47, 2.8, 0.75, glass);
    // Caja trasera (pick-up)
    box(2.9, 0.72, 2.05, 0, 1.95, 2.55, paint);
    box(2.55, 0.12, 1.8, 0, 1.65, 2.55, dark);
    box(0.15, 0.7, 2.05, -1.4, 2.05, 2.55, paint);
    box(0.15, 0.7, 2.05, 1.4, 2.05, 2.55, paint);
    box(2.9, 0.7, 0.15, 0, 2.05, 3.55, paint);
    // Pasos de rueda / guardabarros
    for (const sx of [-1, 1]) for (const sz of [-2.15, 2.15]) {
      box(0.42, 0.45, 1.9, sx * 1.55, 1.65, sz, dark);
    }
    // Parachoques delantero con defenda (bull bar)
    box(3.2, 0.45, 0.4, 0, 1.35, -3.65, dark);
    box(2.8, 0.14, 0.14, 0, 2.25, -3.75, chrome);
    for (const sx of [-1.1, 0, 1.1]) box(0.12, 0.95, 0.12, sx, 1.8, -3.75, chrome);
    // Faros
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff6d2, emissive: 0xffe9a0, emissiveIntensity: 1.1 });
    box(0.72, 0.34, 0.12, -1.05, 2.05, -3.42, headMat);
    box(0.72, 0.34, 0.12, 1.05, 2.05, -3.42, headMat);
    box(0.28, 0.2, 0.12, -1.45, 2.05, -3.42, amber);
    box(0.28, 0.2, 0.12, 1.45, 2.05, -3.42, amber);
    // Focos auxiliares en el techo
    for (const sx of [-0.85, 0, 0.85]) {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.2, 10), headMat);
      f.rotation.x = Math.PI / 2;
      f.position.set(sx, 3.7, 0.6);
      body.add(f);
    }
    box(2.3, 0.1, 0.25, 0, 3.65, 0.65, dark); // barra de techo
    // Pilastras / barra antivuelco
    const barMat = new THREE.MeshStandardMaterial({ color: 0x1e2324, roughness: 0.6, metalness: 0.4 });
    for (const sx of [-1.2, 1.2]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.4, 6), barMat);
      b.position.set(sx, 3.3, 1.85); b.castShadow = true; body.add(b);
    }
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 6), barMat);
    top.rotation.z = Math.PI / 2; top.position.set(0, 3.95, 1.85); body.add(top);
    // Retrovisores
    for (const sx of [-1, 1]) box(0.32, 0.22, 0.16, sx * 1.68, 2.8, -0.35, dark);
    // Luces traseras (cambian al frenar)
    const tailMat = new THREE.MeshStandardMaterial({ color: 0xb61c16, emissive: 0x330402, roughness: 0.4 });
    box(0.34, 0.62, 0.12, -1.25, 2.05, 3.63, tailMat);
    box(0.34, 0.62, 0.12, 1.25, 2.05, 3.63, tailMat);
    // Escape
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.7, 8), chrome);
    ex.rotation.x = Math.PI / 2; ex.position.set(1.0, 0.9, 3.6); body.add(ex);

    // Ruedas todoterreno con tacos
    const wheelGeo = new THREE.CylinderGeometry(0.78, 0.78, 0.56, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.59, 10);
    rimGeo.rotateZ(Math.PI / 2);
    const wheelPivots = [], wheelSpins = [];
    for (const sx of [-1, 1]) for (const sz of [-2.25, 2.25]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * 1.62, 0.78, sz);
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(wheelGeo, rubber);
      tire.castShadow = true;
      spin.add(tire);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      spin.add(rim);
      // Tacos de la llanta
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        const lug = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.14, 0.24), rubber);
        lug.position.set(0, Math.cos(a) * 0.78, Math.sin(a) * 0.78);
        lug.rotation.x = -a;
        spin.add(lug);
      }
      pivot.add(spin);
      root.add(pivot);
      wheelPivots.push(pivot);
      wheelSpins.push(spin);
    }

    // Faros delanteros reales (spotlights)
    const spot = new THREE.SpotLight(0xfff1cc, 1.25, 75, Math.PI / 5, 0.5, 1.2);
    spot.position.set(0, 2.4, -3.3);
    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(0, 0.5, -28);
    root.add(spot); root.add(spotTarget);
    spot.target = spotTarget;

    return { root, body, wheelPivots, wheelSpins, tailMat };
  }

  const truck = buildTruck();
  scene.add(truck.root);

  // ---------- Estado del juego ----------
  const state = {
    mode: 'menu', // menu | playing | won
    pos: new THREE.Vector3(),
    yaw: 0,
    speed: 0,
    lateral: 0,
    steer: 0,
    pitch: 0,
    roll: 0,
    wheelSpin: 0,
    trackIndex: 0,
    trackDist: 0,
    lap: 1,
    elapsed: 0,
    passed: new Set(),
    lastIdx: 0,
    wrongWayTime: 0,
    camMode: 0,
    camPos: new THREE.Vector3(),
    camLook: new THREE.Vector3(),
    toastTimer: 0,
    cineIdx: 0
  };

  const keys = Object.create(null);
  const SECTORS = 24;
  const MAX_SPEED = 42;
  const SPEED_DISPLAY = 3.05;

  const ui = {
    hud: document.getElementById('hud'),
    start: document.getElementById('start-screen'),
    win: document.getElementById('win-screen'),
    loading: document.getElementById('loading'),
    lap: document.getElementById('lap-text'),
    time: document.getElementById('time-text'),
    speed: document.getElementById('speed-text'),
    speedFill: document.getElementById('speed-fill'),
    gear: document.getElementById('gear-text'),
    progress: document.getElementById('progress-fill'),
    wrongWay: document.getElementById('wrong-way'),
    offroad: document.getElementById('offroad-warn'),
    toast: document.getElementById('toast'),
    winTime: document.getElementById('win-time'),
    soundBtn: document.getElementById('btn-sound'),
    minimap: document.getElementById('minimap')
  };
  const mmCtx = ui.minimap.getContext('2d');

  function formatTime(s) {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const d = Math.floor((s * 10) % 10);
    return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0') + '.' + d;
  }
  function showToast(text, duration) {
    ui.toast.textContent = text;
    ui.toast.classList.remove('hidden');
    state.toastTimer = duration || 2.2;
  }
  function yawFromTangent(tan) {
    return Math.atan2(-tan.x, -tan.z);
  }

  function placeAtTrack(index, keepProgress) {
    const i = ((index % TRACK_N) + TRACK_N) % TRACK_N;
    const p = trackPts[i];
    state.pos.set(p.x, p.y + 0.18, p.z);
    state.yaw = yawFromTangent(trackTan[i]);
    state.speed = 0;
    state.lateral = 0;
    state.steer = 0;
    state.pitch = 0;
    state.roll = 0;
    state.trackIndex = i;
    state.lastIdx = i;
    state.trackDist = 0;
    if (!keepProgress) {
      state.passed.clear();
      state.passed.add(Math.floor(i / TRACK_N * SECTORS));
    }
    syncTruckTransform();
    snapCamera();
  }

  function resetRace() {
    state.lap = 1;
    state.elapsed = 0;
    state.wrongWayTime = 0;
    placeAtTrack(0);
    updateHUD();
  }

  function startGame() {
    resetRace();
    state.mode = 'playing';
    ui.start.classList.add('hidden');
    ui.win.classList.add('hidden');
    ui.hud.classList.remove('hidden');
    initAudio();
    showToast('¡VUELTA 1 DE 2!', 2.2);
  }

  function goHome() {
    state.mode = 'menu';
    resetRace();
    ui.hud.classList.add('hidden');
    ui.win.classList.add('hidden');
    ui.start.classList.remove('hidden');
    muteEngine();
  }

  function winRace() {
    state.mode = 'won';
    ui.winTime.textContent = formatTime(state.elapsed);
    ui.win.classList.remove('hidden');
    muteEngine();
  }

  // ---------- Sonido de motor (sintetizado) ----------
  let audioCtx = null, osc1 = null, osc2 = null, engineGain = null, engineFilter = null;
  let soundOn = true;
  function initAudio() {
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        osc1 = audioCtx.createOscillator();
        osc2 = audioCtx.createOscillator();
        engineFilter = audioCtx.createBiquadFilter();
        engineGain = audioCtx.createGain();
        osc1.type = 'sawtooth';
        osc2.type = 'triangle';
        engineFilter.type = 'lowpass';
        engineFilter.frequency.value = 420;
        engineGain.gain.value = 0;
        osc1.connect(engineFilter);
        osc2.connect(engineFilter);
        engineFilter.connect(engineGain);
        engineGain.connect(audioCtx.destination);
        osc1.start(); osc2.start();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* sin audio */ }
  }
  function updateAudio(throttle) {
    if (!audioCtx || state.mode !== 'playing') return;
    const sp = Math.abs(state.speed);
    const rpm = 48 + sp * 3.9 + (throttle ? 22 : 0);
    osc1.frequency.setTargetAtTime(rpm, audioCtx.currentTime, 0.06);
    osc2.frequency.setTargetAtTime(rpm * 0.5, audioCtx.currentTime, 0.06);
    engineFilter.frequency.setTargetAtTime(280 + sp * 22 + (throttle ? 180 : 0), audioCtx.currentTime, 0.08);
    engineGain.gain.setTargetAtTime(soundOn ? (0.018 + sp * 0.0009 + (throttle ? 0.012 : 0)) : 0, audioCtx.currentTime, 0.1);
  }
  function muteEngine() {
    if (engineGain && audioCtx) engineGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.05);
  }

  // ---------- Entrada ----------
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;
    if (e.repeat) return;
    if (e.code === 'KeyR' && state.mode === 'playing') {
      placeAtTrack(state.trackIndex, true);
      showToast('Vuelta a la pista', 1.3);
    }
    if (e.code === 'KeyC') state.camMode = (state.camMode + 1) % 3;
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
    document.querySelectorAll('.touch-btn.active').forEach((b) => b.classList.remove('active'));
  });

  // Botones táctiles con captura de puntero (soporta multi-touch)
  document.querySelectorAll('.touch-btn').forEach((btn) => {
    const code = btn.dataset.key;
    const action = btn.dataset.action;
    const press = (e) => {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignorar */ }
      btn.classList.add('active');
      if (code) keys[code] = true;
      else if (action === 'reset-track' && state.mode === 'playing') {
        placeAtTrack(state.trackIndex, true);
        showToast('Vuelta a la pista', 1.3);
      }
    };
    const release = (e) => {
      e.preventDefault();
      btn.classList.remove('active');
      if (code) keys[code] = false;
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  // Pestañas de controles en la pantalla de inicio
  const tabPc = document.getElementById('tab-pc');
  const tabTouch = document.getElementById('tab-touch');
  const ctrlPc = document.getElementById('controls-pc');
  const ctrlTouch = document.getElementById('controls-touch');
  function setControlsTab(touch) {
    tabPc.classList.toggle('active', !touch);
    tabTouch.classList.toggle('active', touch);
    ctrlPc.classList.toggle('hidden', touch);
    ctrlTouch.classList.toggle('hidden', !touch);
  }
  let userChoseTab = false;
  const coarseMq = window.matchMedia('(pointer: coarse)');
  function autoTab() {
    if (!userChoseTab && (isTouchDevice || coarseMq.matches || window.innerWidth <= 900)) setControlsTab(true);
  }
  setControlsTab(isTouchDevice || coarseMq.matches || window.innerWidth <= 900);
  window.addEventListener('touchstart', () => setControlsTab(true), { passive: true, once: true });
  if (coarseMq.addEventListener) coarseMq.addEventListener('change', autoTab);
  window.addEventListener('resize', autoTab);
  tabPc.addEventListener('click', () => { userChoseTab = true; setControlsTab(false); });
  tabTouch.addEventListener('click', () => { userChoseTab = true; setControlsTab(true); });

  document.getElementById('btn-play').addEventListener('click', startGame);
  document.getElementById('btn-play-again').addEventListener('click', startGame);
  document.getElementById('btn-restart').addEventListener('click', () => {
    if (state.mode !== 'playing') return;
    resetRace();
    showToast('Carrera reiniciada', 1.6);
  });
  document.getElementById('btn-home').addEventListener('click', goHome);
  document.getElementById('btn-win-home').addEventListener('click', goHome);
  document.getElementById('btn-cam').addEventListener('click', () => { state.camMode = (state.camMode + 1) % 3; });
  ui.soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    ui.soundBtn.textContent = soundOn ? '🔊' : '🔇';
    if (soundOn) initAudio();
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---------- Física de conducción ----------
  function syncTruckTransform() {
    truck.root.position.copy(state.pos);
    truck.root.rotation.set(state.pitch, state.yaw, state.roll, 'YXZ');
  }
  function snapCamera() {
    const fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
    state.camPos.set(state.pos.x - fx * 12, state.pos.y + 5.5, state.pos.z - fz * 12);
    state.camLook.set(state.pos.x + fx * 9, state.pos.y + 1.8, state.pos.z + fz * 9);
    camera.position.copy(state.camPos);
    camera.lookAt(state.camLook);
  }

  function resolveObstacles(fx, fz) {
    const cx = Math.floor(state.pos.x / OBST_CELL), cz = Math.floor(state.pos.z / OBST_CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const list = obstacleGrid.get((cx + dx) + ',' + (cz + dz));
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        const ox = state.pos.x - o.x, oz = state.pos.z - o.z;
        const minDist = o.r + 1.55;
        const d2 = ox * ox + oz * oz;
        if (d2 < minDist * minDist && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = minDist - d;
          state.pos.x += (ox / d) * push;
          state.pos.z += (oz / d) * push;
          state.speed *= 0.72;
          state.lateral *= 0.3;
        }
      }
    }
  }

  function updatePhysics(dt) {
    const throttle = (keys.KeyW || keys.ArrowUp) ? 1 : 0;
    const brake = (keys.KeyS || keys.ArrowDown) ? 1 : 0;
    const left = (keys.KeyA || keys.ArrowLeft) ? 1 : 0;
    const right = (keys.KeyD || keys.ArrowRight) ? 1 : 0;
    const handbrake = !!keys.Space;

    const fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
    const rx = Math.cos(state.yaw), rz = -Math.sin(state.yaw);

    // Pendiente en la dirección de avance
    const hF = drivingHeight(state.pos.x + fx * 3, state.pos.z + fz * 3, state.trackIndex);
    const hB = drivingHeight(state.pos.x - fx * 3, state.pos.z - fz * 3, state.trackIndex);
    const slope = (hF - hB) / 6;

    let accel = 0;
    if (throttle) accel += 30 * (1 - Math.max(0, state.speed) / MAX_SPEED * 0.55);
    if (brake) accel -= state.speed > 1.0 ? 44 : 17;
    accel -= slope * 20;                       // gravedad en subidas / bajadas
    accel -= state.speed * 0.42 + Math.sign(state.speed) * 2.0;
    if (state.trackDist > ROAD_HALF + CURB_W) {
      // Terreno accidentado fuera de la pista (la 4x4 sigue avanzando, pero más lento)
      accel -= Math.sign(state.speed) * Math.min(9, 3 + (state.trackDist - ROAD_HALF - CURB_W) * 0.45);
    }
    if (handbrake) accel -= Math.sign(state.speed) * 52;

    const prevSpeed = state.speed;
    state.speed = clamp(state.speed + accel * dt, -14, MAX_SPEED);
    if (!throttle && !brake && Math.abs(state.speed) < 0.35) state.speed = 0;
    // Evita que el freno de mano invierta el sentido
    if (handbrake && Math.sign(state.speed) !== Math.sign(prevSpeed) && !brake) state.speed = 0;

    // Dirección
    const steerInput = left - right;
    const targetSteer = steerInput * 0.56;
    state.steer = lerp(state.steer, targetSteer, 1 - Math.exp(-9 * dt));
    const speedFactor = clamp(Math.abs(state.speed) / 7, 0, 1);
    const turn = state.steer * (0.85 + 0.55 * (1 - speedFactor)) * speedFactor
      * Math.sign(state.speed || 1) * 2.35 * dt;
    state.yaw += turn;

    // Deslizamiento lateral suave (derapeo)
    state.lateral += turn * state.speed * 0.14;
    state.lateral *= Math.exp(-(handbrake ? 2.6 : 8.0) * dt);

    const nfx = -Math.sin(state.yaw), nfz = -Math.cos(state.yaw);
    const nrx = Math.cos(state.yaw), nrz = -Math.sin(state.yaw);
    state.pos.x += (nfx * state.speed + nrx * state.lateral) * dt;
    state.pos.z += (nfz * state.speed + nrz * state.lateral) * dt;

    // Límites del mapa
    state.pos.x = clamp(state.pos.x, -1160, 1160);
    state.pos.z = clamp(state.pos.z, -1160, 1160);

    const nt = nearestTrack(state.pos.x, state.pos.z, state.trackIndex);
    state.trackDist = nt.dist;
    resolveObstacles(nfx, nfz);

    // Altura e inclinación sobre el terreno
    const targetY = drivingHeight(state.pos.x, state.pos.z, nt.index);
    state.pos.y = lerp(state.pos.y, targetY, 1 - Math.exp(-22 * dt));
    const hFront = drivingHeight(state.pos.x + nfx * 2.7, state.pos.z + nfz * 2.7, nt.index);
    const hBack = drivingHeight(state.pos.x - nfx * 2.7, state.pos.z - nfz * 2.7, nt.index);
    const hRight = drivingHeight(state.pos.x + nrx * 1.5, state.pos.z + nrz * 1.5, nt.index);
    const hLeft = drivingHeight(state.pos.x - nrx * 1.5, state.pos.z - nrz * 1.5, nt.index);
    state.pitch = lerp(state.pitch, Math.atan2(hFront - hBack, 5.4), 1 - Math.exp(-12 * dt));
    state.roll = lerp(state.roll, Math.atan2(hRight - hLeft, 3.0), 1 - Math.exp(-12 * dt));
    syncTruckTransform();

    // Ruedas y luces
    state.wheelSpin += state.speed * dt / 0.78;
    for (let i = 0; i < 4; i++) {
      truck.wheelSpins[i].rotation.x = state.wheelSpin;
      if (i < 2) truck.wheelPivots[i].rotation.y = state.steer;
    }
    const braking = brake || handbrake;
    truck.tailMat.emissive.setHex(braking ? 0xff1a08 : 0x330402);
    truck.tailMat.emissiveIntensity = braking ? 1.5 : 1;

    updateLaps(nt.index);
    updateAudio(throttle);
    updateCamera(dt, nfx, nfz);
  }

  function updateLaps(idx) {
    const prev = state.lastIdx;
    const sec = Math.floor(idx / TRACK_N * SECTORS);
    if (state.trackDist < 26) state.passed.add(sec);

    // Cruce hacia adelante por la línea de inicio
    if (prev > TRACK_N * 0.8 && idx < TRACK_N * 0.2) {
      if (state.passed.size >= SECTORS * 0.68) {
        if (state.lap >= TOTAL_LAPS) {
          winRace();
        } else {
          state.lap++;
          state.passed.clear();
          state.passed.add(0);
          showToast('¡VUELTA ' + state.lap + ' DE ' + TOTAL_LAPS + '!', 2.5);
        }
      }
    }
    // Sentido contrario (cruce inverso o retroceso sostenido)
    let delta = idx - prev;
    if (delta > TRACK_N / 2) delta -= TRACK_N;
    if (delta < -TRACK_N / 2) delta += TRACK_N;
    if (delta < -2 && Math.abs(state.speed) > 4) state.wrongWayTime = 1.2;
    else state.wrongWayTime = Math.max(0, state.wrongWayTime - 0.5);

    state.lastIdx = idx;
    state.trackIndex = idx;
  }

  function updateCamera(dt, fx, fz) {
    const desired = new THREE.Vector3();
    const look = new THREE.Vector3();
    if (state.camMode === 0) {
      // Seguimiento clásico
      desired.set(state.pos.x - fx * 12.5, state.pos.y + 5.4, state.pos.z - fz * 12.5);
      look.set(state.pos.x + fx * 10, state.pos.y + 1.9, state.pos.z + fz * 10);
    } else if (state.camMode === 1) {
      // Vista amplia desde arriba
      desired.set(state.pos.x - fx * 19, state.pos.y + 11.5, state.pos.z - fz * 19);
      look.set(state.pos.x + fx * 12, state.pos.y + 1.5, state.pos.z + fz * 12);
    } else {
      // Capó
      desired.set(state.pos.x + fx * 0.6, state.pos.y + 3.05, state.pos.z + fz * 0.6);
      look.set(state.pos.x + fx * 26, state.pos.y + 2.2, state.pos.z + fz * 26);
    }
    const smoothPos = state.camMode === 2 ? 1 - Math.exp(-20 * dt) : 1 - Math.exp(-6.5 * dt);
    state.camPos.lerp(desired, smoothPos);
    state.camLook.lerp(look, 1 - Math.exp(-10 * dt));
    if (state.camMode !== 2) {
      const minY = drivingHeight(state.camPos.x, state.camPos.z, state.trackIndex) + 1.4;
      if (state.camPos.y < minY) state.camPos.y = minY;
    }
    camera.position.copy(state.camPos);
    camera.lookAt(state.camLook);
  }

  // ---------- HUD y minimapa ----------
  function updateHUD() {
    ui.lap.textContent = Math.min(state.lap, TOTAL_LAPS) + ' / ' + TOTAL_LAPS;
    ui.time.textContent = formatTime(state.elapsed);
    const kmh = Math.round(Math.abs(state.speed) * SPEED_DISPLAY);
    ui.speed.textContent = kmh;
    ui.speedFill.style.width = clamp(kmh / (MAX_SPEED * SPEED_DISPLAY) * 100, 0, 100) + '%';
    ui.gear.textContent = state.speed < -0.4 ? 'R' : state.speed > 0.4 ? 'D' : 'N';
    const total = state.mode === 'won'
      ? 100
      : ((state.lap - 1) + state.trackIndex / TRACK_N) / TOTAL_LAPS * 100;
    ui.progress.style.width = clamp(total, 0, 100) + '%';
    ui.wrongWay.classList.toggle('hidden', state.wrongWayTime <= 0);
    ui.offroad.classList.toggle('hidden', state.trackDist <= ROAD_HALF + CURB_W + 1);
    if (state.toastTimer > 0 && state.toastTimer - 0.016 <= 0) ui.toast.classList.add('hidden');
  }

  // Precalcula la proyección del circuito para el minimapa
  const mmBounds = (function () {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of trackPts) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
    }
    const pad = 30;
    return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
  })();
  function mmPos(x, z) {
    const w = ui.minimap.width, h = ui.minimap.height;
    const sx = (x - mmBounds.minX) / (mmBounds.maxX - mmBounds.minX);
    const sz = (z - mmBounds.minZ) / (mmBounds.maxZ - mmBounds.minZ);
    const s = Math.min(w, h) * 0.88;
    return [w / 2 + (sx - 0.5) * s, h / 2 + (sz - 0.5) * s];
  }
  function drawMinimap() {
    const ctx = mmCtx, w = ui.minimap.width, h = ui.minimap.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(10, 22, 14, 0.85)';
    ctx.fillRect(0, 0, w, h);
    // Borde rojo de la pista
    ctx.beginPath();
    for (let i = 0; i < TRACK_N; i += 4) {
      const p = trackPts[i], q = mmPos(p.x, p.z);
      if (i === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]);
    }
    ctx.closePath();
    ctx.strokeStyle = '#e5241d';
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.strokeStyle = '#666b63';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // Inicio / meta
    const sp = mmPos(trackPts[0].x, trackPts[0].z);
    ctx.fillStyle = '#fff';
    ctx.fillRect(sp[0] - 3, sp[1] - 3, 6, 6);
    // Camioneta
    const tp = mmPos(state.pos.x, state.pos.z);
    ctx.save();
    ctx.translate(tp[0], tp[1]);
    ctx.rotate(-state.yaw + Math.PI);
    ctx.fillStyle = '#ffd35c';
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(4.2, 5); ctx.lineTo(0, 2.5); ctx.lineTo(-4.2, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ---------- Cinemática de la pista en el menú ----------
  const cinePoint = new THREE.Vector3();
  function updateCinematic(dt, now) {
    // Recorrido aéreo continuo sobre el circuito (~18 unidades/s)
    state.cineIdx = ((state.cineIdx + dt * 4.2) % TRACK_N + TRACK_N) % TRACK_N;
    const i = Math.floor(state.cineIdx);
    const j = (i + 1) % TRACK_N;
    const p = cinePoint.lerpVectors(trackPts[i], trackPts[j], state.cineIdx - i);
    const tan = trackTan[i], right = trackRight[i];
    const tanLook = trackTan[(i + 5) % TRACK_N];
    const portrait = window.innerWidth <= 820 && window.innerHeight > window.innerWidth;
    // En escritorio la pista se encuadra en la mitad derecha; en móvil, centrada
    const side = portrait ? 0 : -7;
    const sway = portrait ? 0 : Math.sin(now * 0.00045) * 1.2;
    const camSide = portrait ? 0 : -1.0 + sway * 0.3;

    camera.position.set(
      p.x - tan.x * 8 + right.x * camSide,
      p.y + 4.8,
      p.z - tan.z * 8 + right.z * camSide
    );
    camera.lookAt(
      p.x + tanLook.x * 22 + right.x * (side + sway),
      p.y + 1.5,
      p.z + tanLook.z * 22 + right.z * (side + sway)
    );

    sun.position.set(p.x + 90, p.y + 150, p.z + 65);
    sun.target.position.copy(p);
    sun.target.updateMatrixWorld();
  }

  // ---------- Bucle principal ----------
  let lastTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = clamp((now - lastTime) / 1000, 0, 0.05);
    lastTime = now;

    if (state.mode === 'menu') {
      updateCinematic(dt, now);
    } else {
      if (state.mode === 'playing') {
        state.elapsed += dt;
        if (state.toastTimer > 0) {
          state.toastTimer -= dt;
          if (state.toastTimer <= 0) ui.toast.classList.add('hidden');
        }
        updatePhysics(dt);
        updateHUD();
        drawMinimap();
      } else {
        // Victoria: cámara panorámica alrededor de la camioneta
        const a = now * 0.00018;
        camera.position.set(
          state.pos.x + Math.cos(a) * 20,
          state.pos.y + 9,
          state.pos.z + Math.sin(a) * 20
        );
        camera.lookAt(state.pos.x, state.pos.y + 1.8, state.pos.z);
      }
      // El sol y sus sombras siguen a la camioneta
      sun.position.set(state.pos.x + 90, state.pos.y + 150, state.pos.z + 65);
      sun.target.position.copy(state.pos);
      sun.target.updateMatrixWorld();
    }
    if (scene.userData.sky) scene.userData.sky.position.copy(camera.position);

    renderer.render(scene, camera);
  }

  // Inicialización
  placeAtTrack(0);
  drawMinimap();
  updateHUD();
  ui.loading.classList.add('hidden');
  requestAnimationFrame(animate);
})();
