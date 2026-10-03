/**
 * Cena 3D da "Máquina de vendas" (seção Maquina.tsx).
 *
 * Uma plataforma com cinco estações — uma por serviço da Cuscuz — ligadas por
 * uma esteira. Cards percorrem a esteira e mudam de cara a cada estação:
 * post → anúncio → lead → conversa → venda. Tudo procedural (three.js puro,
 * sem modelos nem imagens) e nas cores da marca.
 *
 * Carregada sob demanda (import dinâmico) para o three.js não pesar no
 * carregamento inicial da página.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type EstacaoId = 'social' | 'trafego' | 'site' | 'automacao' | 'vendas';

export type EstacaoInfo = { id: EstacaoId; nome: string; saida: string };

export type CenaOpcoes = {
  /** Família de fonte usada nas telas desenhadas dentro da cena. */
  fonte: string;
  onHover: (id: EstacaoId | null) => void;
  onSelect: (id: EstacaoId) => void;
  onReady: () => void;
  onErro: () => void;
};

export type CenaApi = {
  /** Aproxima a câmera de uma estação (ou volta à vista geral com null). */
  focar: (id: EstacaoId | null) => void;
  /** Destaca uma estação (hover vindo da lista lateral). */
  destacar: (id: EstacaoId | null) => void;
  destruir: () => void;
};

type V3 = [number, number, number];

/** Posição de cada estação na plataforma (x, z), na ordem do fluxo. */
const POSICOES: Record<EstacaoId, [number, number]> = {
  social: [-4.3, 0.3],
  trafego: [-2.0, -2.35],
  site: [1.4, -2.4],
  automacao: [4.2, -0.1],
  vendas: [1.2, 2.75],
};

const COR = {
  navy: 0x030d24,
  azul: 0x0b1c42,
  azulFundo: 0x071634,
  borda: 0x2a3d6b,
  amarelo: 0xfdd92c,
  branco: 0xeef1f7,
};

export function iniciarCena(
  host: HTMLElement,
  labelsHost: HTMLElement,
  estacoesInfo: EstacaoInfo[],
  op: CenaOpcoes,
): CenaApi {
  const limpezas: Array<() => void> = [];
  const ouvir = <K extends keyof HTMLElementEventMap>(
    alvo: HTMLElement | Window | Document,
    tipo: K | string,
    fn: (e: never) => void,
    opts?: AddEventListenerOptions,
  ) => {
    const f = fn as unknown as EventListener;
    alvo.addEventListener(tipo, f, opts);
    limpezas.push(() => alvo.removeEventListener(tipo, f, opts));
  };

  const reduzido = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const toque = matchMedia('(pointer: coarse)').matches;
  const largura = () => Math.max(1, host.clientWidth);
  const altura = () => Math.max(1, host.clientHeight);

  // ---------- renderer ----------
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    op.onErro();
    return { focar: () => {}, destacar: () => {}, destruir: () => {} };
  }
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(devicePixelRatio, largura() < 700 ? 1.5 : 1.75));
  renderer.setSize(largura(), altura());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, largura() / altura(), 0.1, 120);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const sala = new RoomEnvironment();
  const env = pmrem.fromScene(sala, 0.04);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.38;
  sala.dispose();
  pmrem.dispose();

  scene.add(new THREE.HemisphereLight(0xdbe5ff, 0x0a1430, 1.15));
  const sol = new THREE.DirectionalLight(0xfff4d6, 3.4);
  sol.position.set(-4, 12, 7);
  sol.castShadow = true;
  sol.shadow.mapSize.set(2048, 2048);
  Object.assign(sol.shadow.camera, { left: -9, right: 9, top: 8, bottom: -8, near: 0.5, far: 35 });
  sol.shadow.bias = -0.0002;
  sol.shadow.normalBias = 0.03;
  scene.add(sol);
  const contra = new THREE.DirectionalLight(0x7f9cff, 2.4);
  contra.position.set(3, 7, -8);
  scene.add(contra);
  const brilho = new THREE.PointLight(COR.amarelo, 16, 18, 2);
  brilho.position.set(0, 4.5, 0.5);
  scene.add(brilho);

  // ---------- materiais e peças ----------
  const mat = (color: number, metalness = 0.1, roughness = 0.4, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const M = {
    corpo: mat(COR.azul, 0.6, 0.35),
    base: mat(COR.azulFundo, 0.75, 0.32),
    borda: mat(COR.borda, 0.8, 0.25),
    cromo: mat(0xc9d1dc, 0.9, 0.18),
    escuro: mat(0x050b1a, 0.4, 0.4),
    borracha: mat(0x02060f, 0.1, 0.6),
    amarelo: mat(COR.amarelo, 0.35, 0.3),
    branco: mat(COR.branco, 0.2, 0.35),
    luz: mat(COR.amarelo, 0.2, 0.25, { emissive: COR.amarelo, emissiveIntensity: 1.4 }),
  };

  const geos = new Map<string, THREE.BufferGeometry>();
  const geoCaixa = (w: number, h: number, d: number, r: number) => {
    const k = `b${w},${h},${d},${r}`;
    if (!geos.has(k))
      geos.set(k, r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 3, h / 3, d / 3)) : new THREE.BoxGeometry(w, h, d));
    return geos.get(k)!;
  };
  function caixa(pai: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = M.corpo, r = 0.04) {
    const o = new THREE.Mesh(geoCaixa(w, h, d, r), m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    pai.add(o);
    return o;
  }
  function cilindro(pai: THREE.Object3D, r: number, h: number, x: number, y: number, z: number, m: THREE.Material = M.cromo, r2 = r, seg = 24) {
    const k = `c${r},${r2},${h},${seg}`;
    if (!geos.has(k)) geos.set(k, new THREE.CylinderGeometry(r, r2, h, seg));
    const o = new THREE.Mesh(geos.get(k)!, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    pai.add(o);
    return o;
  }
  function textura(w: number, h: number, desenhar?: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    desenhar?.(ctx, w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return { tex, ctx };
  }
  function escrever(c: CanvasRenderingContext2D, txt: string, x: number, y: number, size = 20, cor = '#ffffff', peso = 500) {
    c.fillStyle = cor;
    c.font = `${peso} ${size}px ${op.fonte}`;
    c.fillText(txt, x, y);
  }
  function arredondado(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, cor: string) {
    c.fillStyle = cor;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  }
  function tela(pai: THREE.Object3D, w: number, h: number, x: number, y: number, z: number, tex: THREE.Texture) {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    o.position.set(x, y, z);
    pai.add(o);
    return o;
  }

  // ---------- plataforma ----------
  const maquina = new THREE.Group();
  scene.add(maquina);
  const chao = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.28 }));
  chao.rotation.x = -Math.PI / 2;
  chao.position.y = -0.42;
  chao.receiveShadow = true;
  scene.add(chao);

  caixa(maquina, 12.4, 0.36, 8, 0, -0.1, 0, M.base, 0.16);
  caixa(maquina, 12.2, 0.05, 7.8, 0, 0.1, 0, M.borda, 0.1);
  caixa(maquina, 12.1, 0.08, 7.7, 0, 0.16, 0, M.corpo, 0.1);
  caixa(maquina, 11.4, 0.026, 0.03, 0, -0.16, 4.01, M.luz, 0.01);
  for (const x of [-5.4, 5.4])
    for (const z of [-3.2, 3.2]) {
      cilindro(maquina, 0.36, 0.24, x, -0.3, z, M.borracha);
      cilindro(maquina, 0.06, 0.03, x, 0.215, z, M.cromo, 0.06, 12);
    }

  const placa = textura(1280, 160, (c, w, h) => {
    c.fillStyle = '#071634';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#2a3d6b';
    c.lineWidth = 3;
    c.strokeRect(3, 3, w - 6, h - 6);
    escrever(c, 'CUSCUZ', 40, 78, 44, '#fdd92c', 700);
    escrever(c, 'máquina de vendas  ·  do post à venda', 262, 76, 32, '#c9d3ea', 450);
    escrever(c, 'TRÁFEGO  /  SOCIAL  /  SITES  /  SISTEMAS', 42, 128, 19, '#6f7fa6', 500);
    escrever(c, 'Nº 001', 1130, 126, 22, '#fdd92c');
  });
  const placaMesh = tela(maquina, 5.4, 0.675, -2.7, 0.205, 3.35, placa.tex);
  placaMesh.rotation.x = -Math.PI / 2;

  // ---------- esteira ----------
  const Y_ESTEIRA = 0.78;
  const caminho = new THREE.CatmullRomCurve3(
    ([
      [-3.0, 0.9], [-2.6, -0.6], [-1.6, -1.15], [0, -1.25], [1.5, -1.15], [2.7, -0.6],
      [2.9, 0.5], [2.2, 1.3], [1.0, 1.5], [-0.6, 1.6], [-2.2, 1.6],
    ] as [number, number][]).map(([x, z]) => new THREE.Vector3(x, Y_ESTEIRA, z)),
    true,
    'catmullrom',
    0.3,
  );
  const esteira = new THREE.Group();
  maquina.add(esteira);
  const trilho = new THREE.Mesh(new THREE.TubeGeometry(caminho, 160, 0.34, 8, true), M.escuro);
  trilho.scale.y = 0.3;
  trilho.position.y = Y_ESTEIRA - Y_ESTEIRA * 0.3 - 0.06;
  trilho.receiveShadow = true;
  esteira.add(trilho);

  const N_RIPAS = 140;
  const ripas = new THREE.InstancedMesh(geoCaixa(0.13, 0.06, 0.6, 0.012), M.corpo, N_RIPAS);
  ripas.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ripas.receiveShadow = true;
  esteira.add(ripas);
  const dummy = new THREE.Object3D();
  const pV = new THREE.Vector3();
  const tV = new THREE.Vector3();
  function moverEsteira(t: number) {
    for (let i = 0; i < N_RIPAS; i++) {
      const u = (i / N_RIPAS + t * 0.012) % 1;
      caminho.getPointAt(u, pV);
      caminho.getTangentAt(u, tV);
      dummy.position.copy(pV);
      dummy.rotation.set(0, -Math.atan2(tV.z, tV.x), 0);
      dummy.updateMatrix();
      ripas.setMatrixAt(i, dummy.matrix);
    }
    ripas.instanceMatrix.needsUpdate = true;
  }
  moverEsteira(0);
  for (const lado of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 160; i++) {
      caminho.getPointAt(i / 160, pV);
      caminho.getTangentAt(i / 160, tV);
      pts.push(pV.clone().add(new THREE.Vector3(-tV.z * 0.36 * lado, 0.08, tV.x * 0.36 * lado)));
    }
    esteira.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 160, 0.026, 6, true), M.cromo));
  }
  for (let i = 0; i < 14; i++) {
    const p = caminho.getPointAt(i / 14);
    cilindro(esteira, 0.045, 0.42, p.x, 0.5, p.z, M.cromo);
  }

  // ---------- estações ----------
  type Estacao = EstacaoInfo & {
    grupo: THREE.Group;
    pos: THREE.Vector3;
    frente: THREE.Vector3;
    brilhoMat: THREE.MeshStandardMaterial;
    porta: number;
    label: HTMLButtonElement;
    pulso: number;
  };
  const centro = new THREE.Vector3(0, 0, 0.2);
  const estacoes: Estacao[] = estacoesInfo.map((info, i) => {
    const [x, z] = POSICOES[info.id];
    const grupo = new THREE.Group();
    grupo.position.set(x, 0.23, z);
    // Estações olham para o centro; a da frente (Vendas) olha para fora, para a câmera.
    const angulo = Math.atan2(centro.x - x, centro.z - z) + (info.id === 'vendas' ? Math.PI : 0);
    grupo.rotation.y = angulo;
    maquina.add(grupo);

    const brilhoMat = M.luz.clone();
    brilhoMat.emissiveIntensity = 0.4;
    caixa(grupo, 1.95, 0.12, 1.7, 0, 0.03, 0, M.escuro, 0.1);
    caixa(grupo, 1.88, 0.03, 1.62, 0, 0.12, 0, brilhoMat, 0.09);
    caixa(grupo, 1.93, 0.16, 1.66, 0, 0.21, 0, M.corpo, 0.1);

    const placaTex = textura(512, 112, (c, w, h) => {
      c.fillStyle = '#050b1a';
      c.fillRect(0, 0, w, h);
      escrever(c, String(i + 1).padStart(2, '0'), 22, 74, 42, '#fdd92c', 600);
      escrever(c, info.nome.toUpperCase(), 104, 72, 30, '#e6ebf5', 600);
    });
    tela(grupo, 1.5, 0.33, 0, 0.21, 0.835, placaTex.tex);

    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'maq-label';
    label.innerHTML = `<span class="maq-label__card"><b>${String(i + 1).padStart(2, '0')}</b><span class="maq-label__nome">${info.nome}</span><small>${info.saida}</small></span><span class="maq-label__stem"></span>`;
    label.addEventListener('click', () => op.onSelect(info.id));
    label.addEventListener('mouseenter', () => op.onHover(info.id));
    label.addEventListener('mouseleave', () => op.onHover(null));
    labelsHost.appendChild(label);
    limpezas.push(() => label.remove());

    const pos = new THREE.Vector3(x, 0, z);
    let melhor = 0;
    let dist = Infinity;
    for (let k = 0; k < 400; k++) {
      const p = caminho.getPointAt(k / 400);
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < dist) {
        dist = d;
        melhor = k / 400;
      }
    }
    grupo.traverse((o) => (o.userData.estacao = info.id));
    return {
      ...info,
      grupo,
      pos,
      frente: new THREE.Vector3(Math.sin(angulo), 0, Math.cos(angulo)),
      brilhoMat,
      porta: melhor,
      label,
      pulso: 0,
    };
  });
  const porId = (id: EstacaoId) => estacoes.find((e) => e.id === id);

  // Peças animadas, preenchidas abaixo conforme cada estação existe.
  const engrenagens: THREE.Group[] = [];
  let telaAnuncio: ReturnType<typeof textura> | null = null;
  let telaChat: ReturnType<typeof textura> | null = null;
  let telaVenda: ReturnType<typeof textura> | null = null;
  let coracao: THREE.Mesh | null = null;
  let moeda: THREE.Group | null = null;
  let megafone: THREE.Object3D | null = null;

  function engrenagem(pai: THREE.Object3D, x: number, y: number, z: number, r = 0.26) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    pai.add(g);
    cilindro(g, r, 0.09, 0, 0, 0, M.amarelo);
    cilindro(g, r * 0.62, 0.105, 0, 0, 0, M.escuro);
    cilindro(g, r * 0.2, 0.14, 0, 0, 0, M.cromo);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const dente = caixa(g, r * 0.26, 0.085, r * 0.2, Math.cos(a) * r, 0, Math.sin(a) * r, M.amarelo, 0.008);
      dente.rotation.y = -a;
    }
    engrenagens.push(g);
    return g;
  }

  // 01 · Social Media — celular com grade de posts e ring light
  {
    const g = porId('social')?.grupo;
    if (g) {
      caixa(g, 0.95, 1.75, 0.12, 0.15, 1.2, -0.1, M.corpo, 0.12);
      const feed = textura(300, 560, (c, w, h) => {
        c.fillStyle = '#071634';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#fdd92c';
        c.beginPath();
        c.arc(48, 52, 26, 0, Math.PI * 2);
        c.fill();
        escrever(c, '@seunegocio', 88, 48, 20, '#ffffff', 600);
        escrever(c, '12,4 mil seguidores', 88, 72, 14, '#8fa0c8');
        const cores = ['#fdd92c', '#0f2552', '#1c3c80', '#0b1c42', '#fdd92c', '#12285a', '#0f2552', '#1c3c80', '#fdd92c'];
        cores.forEach((cor, i) => {
          const cx = 14 + (i % 3) * 94;
          const cy = 104 + Math.floor(i / 3) * 94;
          arredondado(c, cx, cy, 86, 86, 8, cor);
        });
        arredondado(c, 14, 400, 272, 56, 12, '#fdd92c');
        escrever(c, 'Seguir', 118, 436, 22, '#030d24', 700);
        escrever(c, '♥ 2.318   💬 147', 18, 500, 18, '#c9d3ea');
      });
      tela(g, 0.85, 1.58, 0.15, 1.2, -0.035, feed.tex);
      cilindro(g, 0.03, 1.4, -0.65, 1.0, -0.25, M.cromo);
      const anel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.045, 12, 40), M.luz);
      anel.position.set(-0.65, 1.85, -0.25);
      g.add(anel);
      const cTex = textura(128, 128, (c) => {
        c.textAlign = 'center';
        escrever(c, '♥', 64, 100, 100, '#fdd92c', 700);
      });
      coracao = tela(g, 0.42, 0.42, 0.55, 1.95, 0.05, cTex.tex);
      (coracao.material as THREE.MeshBasicMaterial).transparent = true;
    }
  }

  // 02 · Tráfego Pago — painel com gráfico de campanha e megafone
  {
    const g = porId('trafego')?.grupo;
    if (g) {
      for (const x of [-0.65, 0.65]) cilindro(g, 0.05, 1.2, x, 0.85, -0.2, M.cromo);
      caixa(g, 1.75, 1.08, 0.1, 0, 1.45, -0.2, M.corpo, 0.06);
      telaAnuncio = textura(560, 340);
      tela(g, 1.62, 0.96, 0, 1.45, -0.145, telaAnuncio.tex);
      const mg = new THREE.Group();
      mg.position.set(0.6, 2.25, -0.15);
      mg.rotation.z = -0.5;
      g.add(mg);
      const cone = cilindro(mg, 0.08, 0.5, 0, 0, 0, M.amarelo, 0.24);
      cone.rotation.z = Math.PI / 2;
      cilindro(mg, 0.06, 0.18, -0.3, 0, 0, M.escuro).rotation.z = Math.PI / 2;
      megafone = mg;
    }
  }

  // 03 · Site & Landing Page — monitor com a página
  {
    const g = porId('site')?.grupo;
    if (g) {
      caixa(g, 0.7, 0.06, 0.45, 0, 0.32, -0.1, M.cromo, 0.03);
      cilindro(g, 0.07, 0.65, 0, 0.62, -0.15, M.cromo);
      caixa(g, 1.85, 1.2, 0.1, 0, 1.45, -0.15, M.branco, 0.06);
      const lp = textura(740, 460, (c, w, h) => {
        c.fillStyle = '#030d24';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#0b1c42';
        c.fillRect(0, 0, w, 44);
        ['#fdd92c', '#2a3d6b', '#2a3d6b'].forEach((cor, i) => {
          c.fillStyle = cor;
          c.beginPath();
          c.arc(24 + i * 18, 22, 5, 0, Math.PI * 2);
          c.fill();
        });
        arredondado(c, 90, 12, 260, 20, 6, '#071634');
        escrever(c, 'seusite.com.br', 104, 27, 13, '#8fa0c8');
        escrever(c, 'Venda mais', 40, 130, 54, '#ffffff', 600);
        escrever(c, 'com sustância.', 40, 190, 54, '#fdd92c', 600);
        escrever(c, 'A página certa transforma visita em cliente.', 42, 236, 20, '#8fa0c8');
        arredondado(c, 40, 270, 230, 58, 14, '#fdd92c');
        escrever(c, 'Quero comprar →', 62, 307, 22, '#030d24', 700);
        arredondado(c, 290, 270, 170, 58, 14, '#0b1c42');
        escrever(c, 'Saiba mais', 322, 307, 20, '#ffffff', 500);
        for (let i = 0; i < 3; i++) arredondado(c, 40 + i * 225, 360, 205, 72, 10, '#0b1c42');
      });
      tela(g, 1.72, 1.07, 0, 1.45, -0.095, lp.tex);
    }
  }

  // 04 · Automação & CRM — gabinete com conversa no WhatsApp e engrenagens
  {
    const g = porId('automacao')?.grupo;
    if (g) {
      caixa(g, 1.55, 1.15, 1.0, 0, 0.87, -0.15, M.corpo, 0.1);
      caixa(g, 1.4, 0.95, 0.04, 0, 0.9, 0.36, M.escuro, 0.03);
      telaChat = textura(440, 300);
      tela(g, 1.32, 0.9, 0, 0.9, 0.385, telaChat.tex);
      engrenagem(g, -0.35, 1.52, -0.15, 0.28);
      engrenagem(g, 0.2, 1.52, -0.05, 0.22);
      const cano = new THREE.CatmullRomCurve3(
        ([[0.65, 1.0, -0.6], [0.85, 1.4, -0.6], [0.6, 1.75, -0.4], [0.2, 1.6, -0.2]] as V3[]).map((p) => new THREE.Vector3(...p)),
      );
      g.add(new THREE.Mesh(new THREE.TubeGeometry(cano, 24, 0.03, 8, false), M.luz));
    }
  }

  // 05 · Vendas & Sistemas — painel de vendas e moeda girando
  {
    const g = porId('vendas')?.grupo;
    if (g) {
      caixa(g, 1.6, 0.5, 1.1, 0, 0.55, -0.1, M.branco, 0.1);
      const painel = new THREE.Group();
      painel.position.set(0, 1.25, -0.35);
      painel.rotation.x = -0.25;
      g.add(painel);
      caixa(painel, 1.55, 0.95, 0.1, 0, 0, 0, M.corpo, 0.06);
      telaVenda = textura(520, 320);
      tela(painel, 1.44, 0.86, 0, 0, 0.055, telaVenda.tex);
      for (let i = 0; i < 3; i++) caixa(g, 0.32, 0.06, 0.2, -0.45 + i * 0.45, 0.83, 0.2, i === 2 ? M.amarelo : M.corpo, 0.02);
      const m = new THREE.Group();
      m.position.set(0.55, 2.15, 0.2);
      g.add(m);
      const disco = cilindro(m, 0.24, 0.06, 0, 0, 0, M.amarelo, 0.24, 32);
      disco.rotation.x = Math.PI / 2;
      const rTex = textura(128, 128, (c) => {
        c.textAlign = 'center';
        escrever(c, 'R$', 64, 84, 52, '#7a5a00', 800);
      });
      for (const lado of [1, -1]) {
        const s = tela(m, 0.34, 0.34, 0, 0, 0.032 * lado, rTex.tex);
        if (lado < 0) s.rotation.y = Math.PI;
        (s.material as THREE.MeshBasicMaterial).transparent = true;
      }
      moeda = m;
    }
  }

  // Telas animadas: redesenhadas em ritmo baixo (não a cada frame).
  function desenharAnuncio(t: number) {
    if (!telaAnuncio) return;
    const c = telaAnuncio.ctx;
    c.fillStyle = '#071634';
    c.fillRect(0, 0, 560, 340);
    c.fillStyle = '#3ddc84';
    c.beginPath();
    c.arc(30, 32, 7, 0, Math.PI * 2);
    c.fill();
    escrever(c, 'campanha ativa', 46, 39, 18, '#c9d3ea');
    escrever(c, 'Meta · Google', 400, 39, 16, '#8fa0c8');
    const base = [28, 36, 33, 48, 55, 52, 68, 76, 88];
    base.forEach((v, i) => {
      const hh = (v / 100) * 190 * (0.92 + 0.08 * Math.sin(t * 2 + i));
      const grad = c.createLinearGradient(0, 260 - hh, 0, 260);
      grad.addColorStop(0, i === base.length - 1 ? '#fdd92c' : 'rgba(253,217,44,.6)');
      grad.addColorStop(1, 'rgba(253,217,44,.08)');
      c.fillStyle = grad;
      c.fillRect(30 + i * 56, 260 - hh, 40, hh);
    });
    arredondado(c, 30, 284, 110, 36, 18, '#fdd92c');
    escrever(c, 'ROAS ↑', 50, 309, 18, '#030d24', 700);
    arredondado(c, 152, 284, 100, 36, 18, '#0b1c42');
    escrever(c, 'CPA ↓', 176, 309, 18, '#c9d3ea', 600);
    const cliques = 1200 + Math.floor((t * 37) % 800);
    escrever(c, `${cliques.toLocaleString('pt-BR')} cliques`, 330, 310, 20, '#ffffff', 600);
    telaAnuncio.tex.needsUpdate = true;
  }
  function desenharChat(t: number) {
    if (!telaChat) return;
    const c = telaChat.ctx;
    c.fillStyle = '#071634';
    c.fillRect(0, 0, 440, 300);
    c.fillStyle = '#0b1c42';
    c.fillRect(0, 0, 440, 46);
    c.fillStyle = '#3ddc84';
    c.beginPath();
    c.arc(28, 23, 13, 0, Math.PI * 2);
    c.fill();
    escrever(c, 'Novo lead · WhatsApp', 52, 30, 17, '#ffffff', 600);
    const msgs: Array<[string, boolean]> = [
      ['Oi! Vi o anúncio, quero saber mais.', false],
      ['Olá, Ana! Te mando os detalhes 👇', true],
      ['Perfeito, quero fechar!', false],
    ];
    const visiveis = 1 + (Math.floor(t * 0.6) % 4);
    msgs.slice(0, Math.min(3, visiveis)).forEach(([txt, nosso], i) => {
      const y = 62 + i * 74;
      const w = 300;
      const x = nosso ? 440 - w - 16 : 16;
      arredondado(c, x, y, w, 56, 14, nosso ? '#fdd92c' : '#12285a');
      escrever(c, txt, x + 14, y + 34, 16, nosso ? '#030d24' : '#e6ebf5', nosso ? 600 : 500);
    });
    telaChat.tex.needsUpdate = true;
  }
  let vendasTotal = 47;
  function desenharVenda(t: number) {
    if (!telaVenda) return;
    const c = telaVenda.ctx;
    c.fillStyle = '#071634';
    c.fillRect(0, 0, 520, 320);
    escrever(c, 'VENDA REALIZADA', 24, 42, 20, '#3ddc84', 600);
    escrever(c, '+ R$ 1.497', 24, 112, 58, '#fdd92c', 700);
    escrever(c, `${vendasTotal} vendas este mês`, 26, 150, 18, '#8fa0c8');
    c.strokeStyle = '#fdd92c';
    c.lineWidth = 4;
    c.beginPath();
    const pts = [250, 236, 240, 212, 200, 205, 180, 166, 150, 128];
    pts.forEach((y, i) => {
      const yy = y + 6 * Math.sin(t + i);
      if (i === 0) c.moveTo(24 + i * 52, yy);
      else c.lineTo(24 + i * 52, yy);
    });
    c.stroke();
    c.fillStyle = 'rgba(253,217,44,.12)';
    c.lineTo(24 + 9 * 52, 300);
    c.lineTo(24, 300);
    c.fill();
    telaVenda.tex.needsUpdate = true;
  }

  // ---------- cards viajando na esteira ----------
  const faces = [
    textura(200, 300, (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      arredondado(c, 14, 14, 172, 172, 10, '#fdd92c');
      c.textAlign = 'center';
      escrever(c, '♥', 100, 125, 80, '#030d24', 700);
      c.textAlign = 'left';
      escrever(c, 'POST', 16, 230, 26, '#030d24', 700);
      escrever(c, '2.318 curtidas', 16, 262, 16, '#55607a');
    }),
    textura(200, 300, (c, w, h) => {
      c.fillStyle = '#0b1c42';
      c.fillRect(0, 0, w, h);
      escrever(c, 'ANÚNCIO', 16, 44, 24, '#fdd92c', 700);
      arredondado(c, 16, 64, 168, 120, 8, '#12285a');
      escrever(c, 'Patrocinado', 26, 92, 14, '#8fa0c8');
      arredondado(c, 26, 140, 120, 30, 15, '#fdd92c');
      escrever(c, 'Saiba mais', 40, 161, 15, '#030d24', 700);
      escrever(c, '+ alcance', 16, 236, 20, '#ffffff', 600);
      escrever(c, 'público certo', 16, 266, 16, '#8fa0c8');
    }),
    textura(200, 300, (c, w, h) => {
      c.fillStyle = '#fdd92c';
      c.fillRect(0, 0, w, h);
      escrever(c, 'NOVO', 16, 44, 24, '#030d24', 700);
      escrever(c, 'LEAD', 16, 74, 24, '#030d24', 700);
      c.fillStyle = '#030d24';
      c.beginPath();
      c.arc(100, 150, 40, 0, Math.PI * 2);
      c.fill();
      c.textAlign = 'center';
      escrever(c, 'A', 100, 164, 40, '#fdd92c', 700);
      c.textAlign = 'left';
      escrever(c, 'Ana · Aracaju', 16, 236, 18, '#030d24', 600);
      escrever(c, 'via landing page', 16, 264, 15, '#4a3d00');
    }),
    textura(200, 300, (c, w, h) => {
      c.fillStyle = '#071634';
      c.fillRect(0, 0, w, h);
      escrever(c, 'CONVERSA', 16, 44, 22, '#3ddc84', 700);
      arredondado(c, 16, 64, 150, 44, 12, '#12285a');
      arredondado(c, 34, 120, 150, 44, 12, '#fdd92c');
      arredondado(c, 16, 176, 120, 44, 12, '#12285a');
      escrever(c, 'WhatsApp + CRM', 16, 262, 17, '#c9d3ea', 600);
    }),
    textura(200, 300, (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      escrever(c, 'VENDA', 16, 44, 26, '#030d24', 700);
      escrever(c, 'FECHADA ✓', 16, 76, 22, '#1a8f52', 700);
      c.strokeStyle = '#c9d3ea';
      c.setLineDash([5, 6]);
      c.beginPath();
      c.moveTo(16, 102);
      c.lineTo(184, 102);
      c.stroke();
      escrever(c, 'R$ 1.497', 16, 170, 38, '#030d24', 700);
      escrever(c, 'Obrigado!', 16, 250, 20, '#55607a');
    }),
  ];
  // A ordem dos rostos acompanha a ordem das estações no fluxo.
  const portas = estacoes.map((e) => e.porta);
  const p0 = portas[0] ?? 0;
  const relativa = (u: number) => (u - p0 + 1) % 1;
  const portasRel = portas.map(relativa);

  type Card = { grupo: THREE.Group; rostos: THREE.Mesh[]; fase: number; etapa: number };
  const cards: Card[] = [];
  const N_CARDS = 6;
  for (let i = 0; i < N_CARDS; i++) {
    const g = new THREE.Group();
    maquina.add(g);
    caixa(g, 0.46, 0.7, 0.04, 0, 0, 0, M.branco, 0.02);
    const rostos = faces.map((f) => {
      const s = tela(g, 0.42, 0.65, 0, 0, 0.023, f.tex);
      (s.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
      s.visible = false;
      return s;
    });
    cards.push({ grupo: g, rostos, fase: i / N_CARDS, etapa: -1 });
  }

  function posicionarCards(t: number) {
    for (const card of cards) {
      const u = (card.fase + t * 0.035) % 1;
      caminho.getPointAt(u, pV);
      caminho.getTangentAt(u, tV);
      card.grupo.position.set(pV.x, pV.y + 0.42 + Math.sin(t * 3 + card.fase * 10) * 0.02, pV.z);
      card.grupo.rotation.set(0, -Math.atan2(tV.z, tV.x), 0);
      const r = relativa(u);
      let etapa = 0;
      portasRel.forEach((pr, i) => {
        if (r >= pr) etapa = i;
      });
      if (etapa !== card.etapa) {
        card.rostos.forEach((s, i) => (s.visible = i === etapa));
        card.etapa = etapa;
      }
    }
    // Estação pulsa quando um card passa por ela.
    for (const e of estacoes) {
      let perto = 1;
      for (const card of cards) {
        const u = (card.fase + t * 0.035) % 1;
        let d = Math.abs(u - e.porta);
        d = Math.min(d, 1 - d);
        perto = Math.min(perto, d);
      }
      e.pulso = Math.exp(-(perto * perto) / 0.0006);
    }
  }

  // ---------- câmera e controles ----------
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.enableZoom = false; // a rolagem do mouse continua rolando a página
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.rotateSpeed = 0.5;
  controls.autoRotateSpeed = 0.45;
  if (toque) {
    // No celular o dedo rola a página; a cena só gira sozinha.
    controls.enableRotate = false;
    renderer.domElement.style.touchAction = 'pan-y';
  }

  const alvoCam = new THREE.Vector3();
  const posCam = new THREE.Vector3();
  let animandoCam = false;
  let focada: EstacaoId | null = null;
  function vistaGeral() {
    // Quanto mais estreito o quadro, mais longe a câmera, para a plataforma caber inteira.
    const fator = Math.max(1, 1.5 / camera.aspect);
    alvoCam.set(0, 1.3, 0.3);
    posCam.set(0, 9.6 * fator, 14.2 * fator);
  }
  function focar(id: EstacaoId | null) {
    focada = id;
    const e = id ? porId(id) : undefined;
    if (!e) vistaGeral();
    else {
      alvoCam.copy(e.pos).add(new THREE.Vector3(0, 1.2, 0));
      const fator = Math.max(1, 1.4 / camera.aspect);
      posCam.copy(alvoCam).addScaledVector(e.frente, 6.2 * fator).add(new THREE.Vector3(0, 3.0 * fator, 0));
    }
    animandoCam = true;
    controls.autoRotate = false;
  }
  vistaGeral();
  camera.position.copy(posCam);
  controls.target.copy(alvoCam);
  controls.update();
  let ultimaInteracao = performance.now();
  const aoArrastar = () => {
    animandoCam = false;
    ultimaInteracao = performance.now();
  };
  controls.addEventListener('start', aoArrastar);
  limpezas.push(() => controls.removeEventListener('start', aoArrastar));

  // ---------- hover / clique nas estações ----------
  const raycaster = new THREE.Raycaster();
  const ponteiro = new THREE.Vector2();
  let sobre: EstacaoId | null = null;
  let destacadaExterna: EstacaoId | null = null;
  let downX = 0;
  let downY = 0;
  function estacaoSob(e: PointerEvent): EstacaoId | null {
    const r = renderer.domElement.getBoundingClientRect();
    ponteiro.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ponteiro, camera);
    const hit = raycaster.intersectObjects(estacoes.map((s) => s.grupo), true)[0];
    return (hit?.object.userData.estacao as EstacaoId | undefined) ?? null;
  }
  ouvir(renderer.domElement, 'pointermove', (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const id = estacaoSob(e);
    if (id !== sobre) {
      sobre = id;
      renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
      op.onHover(id);
    }
  });
  ouvir(renderer.domElement, 'pointerleave', () => {
    if (sobre) {
      sobre = null;
      op.onHover(null);
    }
  });
  ouvir(renderer.domElement, 'pointerdown', (e: PointerEvent) => {
    downX = e.clientX;
    downY = e.clientY;
  });
  ouvir(renderer.domElement, 'pointerup', (e: PointerEvent) => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
    const id = estacaoSob(e);
    if (id) op.onSelect(id);
  });
  renderer.domElement.style.cursor = 'grab';

  // ---------- labels HTML sobre as estações ----------
  const ancora = new THREE.Vector3();
  function posicionarLabels() {
    const w = largura();
    const h = altura();
    for (const e of estacoes) {
      ancora.copy(e.pos).add(new THREE.Vector3(0, 2.75, 0));
      ancora.project(camera);
      const x = (ancora.x * 0.5 + 0.5) * w;
      const y = (-ancora.y * 0.5 + 0.5) * h;
      const visivel = ancora.z < 1 && x > -40 && x < w + 40 && y > -20 && y < h + 40;
      e.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      e.label.style.opacity = visivel ? '1' : '0';
      const ativa = e.id === focada || e.id === sobre || e.id === destacadaExterna;
      e.label.classList.toggle('is-on', ativa);
    }
  }

  // ---------- loop ----------
  let t = 0;
  let ultimo = performance.now();
  let raf = 0;
  let visivel = false;
  let ultimoDesenho = -1;
  let pronto = false;
  const jogando = !reduzido;

  function frame(agora: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (agora - ultimo) / 1000);
    ultimo = agora;
    if (jogando) t += dt;

    moverEsteira(t);
    posicionarCards(t);
    for (const g of engrenagens) g.rotation.y += dt * (jogando ? 1.4 : 0) * (engrenagens.indexOf(g) % 2 ? -1.3 : 1);
    if (coracao) {
      const ciclo = (t * 0.6) % 1;
      coracao.position.y = 1.85 + ciclo * 0.6;
      (coracao.material as THREE.MeshBasicMaterial).opacity = Math.sin(ciclo * Math.PI);
    }
    if (moeda) {
      moeda.rotation.y = t * 2;
      moeda.position.y = 2.15 + Math.sin(t * 2) * 0.06;
    }
    if (megafone) megafone.rotation.x = Math.sin(t * 3) * 0.08;
    if (Math.floor(t * 4) !== ultimoDesenho) {
      ultimoDesenho = Math.floor(t * 4);
      desenharAnuncio(t);
      desenharChat(t);
      desenharVenda(t);
    }
    for (const e of estacoes) {
      const ativa = e.id === focada || e.id === sobre || e.id === destacadaExterna;
      const alvo = 0.4 + e.pulso * 1.4 + (ativa ? 1.6 : 0);
      e.brilhoMat.emissiveIntensity += (alvo - e.brilhoMat.emissiveIntensity) * 0.15;
    }

    if (animandoCam) {
      camera.position.lerp(posCam, 0.06);
      controls.target.lerp(alvoCam, 0.08);
      if (camera.position.distanceTo(posCam) < 0.02) animandoCam = false;
    }
    // Volta a girar sozinha depois de um tempo sem interação, na vista geral.
    controls.autoRotate = jogando && !focada && !animandoCam && performance.now() - ultimaInteracao > 4000;
    controls.update();
    renderer.render(scene, camera);
    posicionarLabels();
    if (!pronto) {
      pronto = true;
      op.onReady();
    }
  }
  const iniciar = () => {
    if (raf || !visivel || document.hidden) return;
    ultimo = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const parar = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const io = new IntersectionObserver(([e]) => {
    visivel = !!e?.isIntersecting;
    if (visivel) iniciar();
    else parar();
  });
  io.observe(host);
  limpezas.push(() => io.disconnect());
  ouvir(document, 'visibilitychange', () => (document.hidden ? parar() : iniciar()));

  const ro = new ResizeObserver(() => {
    camera.aspect = largura() / altura();
    camera.updateProjectionMatrix();
    renderer.setSize(largura(), altura());
    if (!focada) {
      vistaGeral();
      animandoCam = true;
    }
  });
  ro.observe(host);
  limpezas.push(() => ro.disconnect());

  return {
    focar,
    destacar: (id) => {
      destacadaExterna = id;
    },
    destruir: () => {
      parar();
      for (const fn of limpezas.reverse()) fn();
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mt of mats) {
          (mt as THREE.MeshBasicMaterial).map?.dispose();
          mt.dispose();
        }
      });
      env.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
