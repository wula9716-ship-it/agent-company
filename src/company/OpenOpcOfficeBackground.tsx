// OpenOPC 预渲染办公室背景（直接照抄其真实像素美术）。
// 本组件只负责「贴背景图」，不参与 agent 坐标/运动逻辑。
// 当前按 960×540 场景做 object-fit: cover 填充；后续如需对齐工位，可改场景尺寸为 640×800。
import officeBg from './sprites/openopc/office-bg.png';

export function OpenOpcOfficeBackground() {
  return (
    <div className="openopc-office-bg">
      <img
        src={officeBg}
        alt=""
        draggable={false}
        className="openopc-office-img"
      />
    </div>
  );
}
