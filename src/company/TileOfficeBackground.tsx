/**
 * TileOfficeBackground - pixel-agents 真实 tileset 渲染办公室背景。
 * 替代 OfficeScene.tsx 里的手搓 SVG（棋盘格/描边墙/SVG桌椅）。
 * 素材来源: JIK-A-4 Metro City (itch.io, CC署名), 方法论参考 pixel-agents。
 *
 * 渲染方式: CSS background-image + <img> 标签 (不引入 canvas 画布)
 * - 地板: div + background-image(灰度 floor_N.png) repeat + pixelated, 渲染时 colorize 上色
 * - 墙: div + background-image(wall_0.png) 按掩码定位
 * - 家具: <img> 引用真实 furniture PNG，按 S2 规则按墙面朝向切换 front/side/back。
 *
 * S4 收尾: 地板灰度母版 + 实时 colorize; 家具/角色脚下椭圆阴影; 家具按 y 深度排序(与角色同规则)。
 */

import { useEffect, useState } from 'react';
import type { Room, OfficePoints, CompanyNode, OfficeLayout } from './types';
import { colorizeFloorTile, hexToColorValue } from './floorColorize';

// ---- 素材导入 (Vite 处理 URL) ----
import f0 from './sprites/tiles/floors/floor_0.png';
import f1 from './sprites/tiles/floors/floor_1.png';
import f2 from './sprites/tiles/floors/floor_2.png';
import f3 from './sprites/tiles/floors/floor_3.png';
import f4 from './sprites/tiles/floors/floor_4.png';
import f5 from './sprites/tiles/floors/floor_5.png';
import f6 from './sprites/tiles/floors/floor_6.png';
import f7 from './sprites/tiles/floors/floor_7.png';
import f8 from './sprites/tiles/floors/floor_8.png';

// 地板母版已统一为灰度 PNG（亮度=花纹）。不同房间挑不同花纹母版 + 单一 ColorValue 上色。
const FLOOR_URLS = [f0, f1, f2, f3, f4, f5, f6, f7, f8];

import wallSheet from './sprites/tiles/walls/wall_0.png';

import deskFront from './sprites/furniture/DESK/DESK_FRONT.png';
import deskBack from './sprites/furniture/DESK/DESK_BACK.png';
import deskSide from './sprites/furniture/DESK/DESK_SIDE.png';
import pcOn1 from './sprites/furniture/PC/PC_FRONT_ON_1.png';
import pcBack from './sprites/furniture/PC/PC_BACK.png';
import pcSide from './sprites/furniture/PC/PC_SIDE.png';
import bookshelf from './sprites/furniture/BOOKSHELF/BOOKSHELF.png';
import plant from './sprites/furniture/PLANT/PLANT.png';
import cactus from './sprites/furniture/CACTUS/CACTUS.png';
import chairFront from './sprites/furniture/CUSHIONED_CHAIR/CUSHIONED_CHAIR_FRONT.png';
import chairBack from './sprites/furniture/CUSHIONED_CHAIR/CUSHIONED_CHAIR_BACK.png';
import chairSide from './sprites/furniture/CUSHIONED_CHAIR/CUSHIONED_CHAIR_SIDE.png';
import whiteboard from './sprites/furniture/WHITEBOARD/WHITEBOARD.png';
import hangingPlant from './sprites/furniture/HANGING_PLANT/HANGING_PLANT.png';
import coffeeTable from './sprites/furniture/COFFEE_TABLE/COFFEE_TABLE.png';
import sofaFront from './sprites/furniture/SOFA/SOFA_FRONT.png';
import doubleBookshelf from './sprites/furniture/DOUBLE_BOOKSHELF/DOUBLE_BOOKSHELF.png';
import largePlantImg from './sprites/furniture/LARGE_PLANT/LARGE_PLANT.png';
import tableFront from './sprites/furniture/TABLE_FRONT/TABLE_FRONT.png';

const TILE = 16;
const WALL_COLS = 4; // 64px / 16px

interface WallTile { col: number; row: number; mask: number; }

function computeRoomWalls(room: Room, tileSize: number): WallTile[] {
  const cols = Math.round(room.w / tileSize);
  const rows = Math.round(room.h / tileSize);
  const sc = Math.round(room.x / tileSize);
  const sr = Math.round(room.y / tileSize);
  const walls: WallTile[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = r === 0, b = r === rows - 1, l = c === 0, rr = c === cols - 1;
      if (!t && !b && !l && !rr) continue;
      let mask = 0;
      if (!t) mask |= 1;
      if (!rr) mask |= 2;
      if (!b) mask |= 4;
      if (!l) mask |= 8;
      walls.push({ col: sc + c, row: sr + r, mask });
    }
  }
  return walls;
}

// ---- S2: 家具朝向 ----
type FurnitureOrientation = 'front' | 'back' | 'side' | 'left';

/** 按工位锚点判断离房间哪面墙最近，决定家具朝向。 */
function nearestWallOrientation(deskX: number, deskY: number, room: Room): FurnitureOrientation {
  const dTop = deskY - room.y;
  const dBottom = room.y + room.h - deskY;
  const dLeft = deskX - room.x;
  const dRight = room.x + room.w - deskX;
  const min = Math.min(dTop, dBottom, dLeft, dRight);
  if (min === dTop) return 'back';      // 上边 -> 朝墙（back）
  if (min === dBottom) return 'front';  // 下边 -> 朝墙（front）
  if (min === dLeft) return 'left';     // 左边 -> 朝左（side 镜像）
  return 'side';                         // 右边 -> 朝右（side）
}

function findRoomForPoint(rooms: Room[] | undefined, x: number, y: number): Room | null {
  if (!rooms) return null;
  for (const r of rooms) {
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
  }
  return null;
}

interface OrientedSprite {
  src: string;
  left: number;
  top: number;
  mirror?: boolean;
}

interface WorkstationConfig {
  desk: OrientedSprite;
  pc: OrientedSprite;
  chair: OrientedSprite;
}

function workstationConfig(orientation: FurnitureOrientation): WorkstationConfig {
  switch (orientation) {
    case 'back': // 朝墙（上），人物坐在桌面上方，面向墙
      return {
        desk: { src: deskBack, left: -24, top: -2 },
        pc: { src: pcBack, left: -8, top: -34 },
        chair: { src: chairBack, left: -8, top: -18 },
      };
    case 'side': // 朝右墙
      return {
        desk: { src: deskSide, left: -8, top: -2 },
        pc: { src: pcSide, left: -8, top: -20 },
        chair: { src: chairSide, left: 10, top: -8 },
      };
    case 'left': // 朝左墙（side 镜像）
      return {
        desk: { src: deskSide, left: -8, top: -2, mirror: true },
        pc: { src: pcSide, left: -8, top: -20, mirror: true },
        chair: { src: chairSide, left: -26, top: -8, mirror: true },
      };
    case 'front': // 默认：朝墙（下）或朝过道
    default:
      return {
        desk: { src: deskFront, left: -24, top: -2 },
        pc: { src: pcOn1, left: -8, top: -20 },
        chair: { src: chairFront, left: -8, top: 18 },
      };
  }
}

/**
 * 单件家具 + 脚下椭圆阴影 + 深度 z 排序。
 * x/y 为父级坐标系下的左上角（顶层家具是画布坐标；collab/boss 内是相对容器坐标）。
 * zBase 取家具"底边"y，保证和角色(脚 y)同一套深度规则，前后遮挡正确。
 */
function FurnItem({
  src, x, y, mirror, zBase, shadowW = 48,
}: {
  src: string;
  x: number;
  y: number;
  mirror?: boolean;
  zBase: number;
  shadowW?: number;
}) {
  return (
    <div
      className="furn-item"
      style={{
        left: x,
        top: y,
        transform: mirror ? 'scaleX(-1)' : undefined,
        zIndex: Math.round(zBase),
      }}
    >
      <div className="furn-shadow" style={{ left: '50%', top: '100%', transform: 'translate(-50%, -50%)', width: shadowW }} aria-hidden />
      <img src={src} alt="" className="furn-img" draggable={false} />
    </div>
  );
}

export function TileOfficeBackground({
  rooms, points, nodes, layout,
}: {
  rooms?: Room[];
  points: OfficePoints;
  nodes: CompanyNode[];
  layout: OfficeLayout;
}) {
  // S4：每个房间按 floorColor 解析单一 ColorValue，运行时把灰度母版染色成 dataURL。
  const [floorTiles, setFloorTiles] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!rooms || rooms.length === 0) return;
    let cancelled = false;
    rooms.forEach((r, ri) => {
      const fi = ri % FLOOR_URLS.length; // 稳定映射：office-a->0, office-b->1, office-c->2
      const color = hexToColorValue(r.floorColor);
      colorizeFloorTile(FLOOR_URLS[fi], color)
        .then((url) => {
          if (cancelled) return;
          setFloorTiles((prev) => (prev[r.id] === url ? prev : { ...prev, [r.id]: url }));
        })
        .catch(() => {
          /* 染色失败就继续用灰度母版兜底 */
        });
    });
    return () => {
      cancelled = true;
    };
  }, [rooms]);

  return (
    <div className="tile-office-bg">
      {/* floor layer：灰度母版 colorize 后的 dataURL（未就绪时退回灰度母版） */}
      {rooms?.map((r, ri) => {
        const fi = ri % FLOOR_URLS.length;
        const url = floorTiles[r.id] ?? FLOOR_URLS[fi];
        return (
          <div key={`tf-${r.id}`} className="tile-floor" style={{
            left: r.x, top: r.y, width: r.w, height: r.h,
            backgroundImage: `url(${url})`,
          }} />
        );
      })}

      {/* wall layer (autotiling boundary) */}
      {rooms?.map((r) => computeRoomWalls(r, TILE).map((w, i) => (
        <div key={`tw-${r.id}-${i}`} className="tile-wall" style={{
          left: w.col * TILE, top: w.row * TILE,
          width: TILE, height: TILE * 2,
          backgroundImage: `url(${wallSheet})`,
          backgroundPosition: `${-(w.mask % WALL_COLS) * TILE}px ${-Math.floor(w.mask / WALL_COLS) * TILE}px`,
        }} />
      )))}

      {/* doorways */}
      {rooms?.map((r) => (r.doorX != null && r.doorY != null ? (
        <div key={`td-${r.id}`} className="tile-doorway"
          style={{ left: r.doorX - 12, top: r.doorY - 4, width: 24, height: 10 }} />
      ) : null))}

      {/* furniture layer: real PNGs replace SVG hand-draw */}

      {/* agent workstations: desk + PC + chair, 按墙面朝向切换；整组作为一个深度单元 */}
      {nodes.map((n) => {
        const desk = layout[n.id] || { deskX: 480, deskY: 270 };
        const dx = desk.deskX, dy = desk.deskY;
        const room = findRoomForPoint(rooms, dx, dy);
        const orientation = room ? nearestWallOrientation(dx, dy, room) : 'front';
        const cfg = workstationConfig(orientation);
        return (
          <div key={`ws-${n.id}`} className="tile-furn workstation" style={{ zIndex: Math.round(dy + 34) }}>
            {/* 工作站整体脚下阴影（落在桌子底边附近） */}
            <div className="furn-shadow" style={{ left: dx, top: dy + 30, width: 64 }} aria-hidden />
            <img src={cfg.desk.src} alt="" className="furn-img furn-desk"
              style={{ left: dx + cfg.desk.left, top: dy + cfg.desk.top, transform: cfg.desk.mirror ? 'scaleX(-1)' : undefined }} draggable={false} />
            <img src={cfg.pc.src} alt="" className="furn-img furn-pc"
              style={{ left: dx + cfg.pc.left, top: dy + cfg.pc.top, transform: cfg.pc.mirror ? 'scaleX(-1)' : undefined }} draggable={false} />
            <img src={cfg.chair.src} alt="" className="furn-img furn-chair"
              style={{ left: dx + cfg.chair.left, top: dy + cfg.chair.top, transform: cfg.chair.mirror ? 'scaleX(-1)' : undefined }} draggable={false} />
          </div>
        );
      })}

      {/* meeting room */}
      {(() => {
        const mt = rooms?.find((r) => r.id === 'office-b');
        if (!mt) return null;
        const cx = mt.x + mt.w / 2, cy = mt.y + mt.h / 2;
        const cxs = [cx - 50, cx, cx + 50];
        return (
          <div className="tile-furn meeting-set" style={{ zIndex: Math.round(cy + 34) }}>
            <FurnItem src={tableFront} x={cx - 70} y={cy - 22} zBase={cy + 20} shadowW={92} />
            {/* 上侧椅子：面向桌子（朝下） */}
            {cxs.map((cx2, i) => <FurnItem key={`mu-${i}`} src={chairFront} x={cx2 - 8} y={cy - 34} zBase={cy - 4} shadowW={28} />)}
            {/* 下侧椅子：面向桌子（朝上） */}
            {cxs.map((cx2, i) => <FurnItem key={`md-${i}`} src={chairBack} x={cx2 - 8} y={cy + 24} zBase={cy + 54} shadowW={28} />)}
          </div>
        );
      })()}

      {/* bookshelves */}
      <FurnItem src={doubleBookshelf} x={248} y={62} zBase={62 + 60} shadowW={64} />
      <FurnItem src={bookshelf} x={892} y={320} zBase={320 + 40} shadowW={44} />

      {/* plants */}
      <FurnItem src={largePlantImg} x={292} y={258} zBase={258 + 64} shadowW={48} />
      <FurnItem src={plant} x={20} y={500} zBase={500 + 40} shadowW={36} />
      <FurnItem src={cactus} x={612} y={190} zBase={190 + 40} shadowW={24} />
      <FurnItem src={hangingPlant} x={480} y={80} zBase={80 + 40} shadowW={36} />

      {/* collab area */}
      <div className="tile-collab-spot" style={{
        left: points.collabSpot.x - 48, top: points.collabSpot.y - 48,
        zIndex: Math.round(points.collabSpot.y + 70),
      }}>
        <FurnItem src={sofaFront} x={16} y={24} zBase={24 + 36} shadowW={64} />
        <FurnItem src={coffeeTable} x={28} y={48} zBase={48 + 24} shadowW={44} />
        <span>协作区</span>
      </div>

      {/* boss podium */}
      <div className="tile-boss-desk" style={{
        left: points.bossPoint.x - 74, top: points.bossPoint.y - 20,
        zIndex: Math.round(points.bossPoint.y + 40),
      }}>
        <FurnItem src={deskFront} x={30} y={18} zBase={18 + 36} shadowW={64} />
        <FurnItem src={whiteboard} x={20} y={-10} zBase={-10 + 50} shadowW={56} />
        <span>老板发布台</span>
      </div>
    </div>
  );
}
