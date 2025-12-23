/**
 * SnakeRenderer：Canvas 渲染器（保守拆分版）
 *
 * 设计原则：
 * - 只做“把当前游戏状态画到 canvas 上”这一件事；不修改任何游戏数据。
 * - 为了做到零行为改动，本渲染器暂时直接读取 `SnakeGame` 实例上的字段（由 `SnakeGame._render()` 传入）。
 *   后续若要进一步解耦，可把 `game` 参数替换成显式的 `RenderState` 快照对象。
 */
export class SnakeRenderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {CanvasRenderingContext2D} ctx
   */
  constructor(canvas, ctx) {
    this.canvas = canvas;
    this.ctx = ctx;
  }

  /**
   * 将当前游戏状态渲染到画布。
   *
   * 注意：此函数严格保持原 `SnakeGame._render()` 的绘制顺序与像素表现。
   *
   * @param {object} game 由 `SnakeGame._render()` 传入的游戏对象（当前为 SnakeGame 实例）。
   * @param {HTMLCanvasElement} game.canvas
   * @param {CanvasRenderingContext2D} game.ctx
   * @param {number} game.cellSize
   * @param {number} game.gridWidth
   * @param {number} game.gridHeight
   * @param {Array<any>} game.snakes
   * @param {any} game.mainSnake
   * @param {Array<any>} game.foods
   * @param {Array<any>} game.poisonZones
   * @param {Array<any>} game.damageTexts
   * @param {any} game.currentPlaneSkill
   */
  render(game) {
    const ctx = this.ctx || (game && game.ctx);
    const canvas = this.canvas || (game && game.canvas);
    if (!ctx || !canvas || !game) return;

    const w = canvas.width;
    const h = canvas.height;
    const size = game.cellSize;

    // Canvas 兼容性：部分环境没有 ctx.roundRect()，需要用 arcTo 做降级，避免整帧渲染抛错
    const roundRectPath = (c, x, y, width, height, radius) => {
      if (c && typeof c.roundRect === "function") {
        c.roundRect(x, y, width, height, radius);
        return;
      }

      const r = Math.max(0, Math.min(Number(radius) || 0, width / 2, height / 2));
      c.moveTo(x + r, y);
      c.arcTo(x + width, y, x + width, y + height, r);
      c.arcTo(x + width, y + height, x, y + height, r);
      c.arcTo(x, y + height, x, y, r);
      c.arcTo(x, y, x + width, y, r);
      c.closePath();
    };


    const gradient = ctx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, "#020617");
    gradient.addColorStop(1, "#022c22");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= game.gridWidth; x++) {
      ctx.beginPath();
      ctx.moveTo(x * size + 0.5, 0);
      ctx.lineTo(x * size + 0.5, h);
      ctx.stroke();
    }
    for (let y = 0; y <= game.gridHeight; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * size + 0.5);
      ctx.lineTo(w, y * size + 0.5);
      ctx.stroke();
    }

    // 渲染对子范围攻击光圈（先画在背景上）
    if (game.poisonZones && game.poisonZones.length) {
      for (const zone of game.poisonZones) {
        const cx = (zone.center.x + 0.5) * size;
        const cy = (zone.center.y + 0.5) * size;
        const radiusGrid =
          zone.currentRadius != null ? zone.currentRadius : zone.radius;
        const radiusPx = radiusGrid * size;

        ctx.save();
        const g = ctx.createRadialGradient(
          cx,
          cy,
          radiusPx * 0.2,
          cx,
          cy,
          radiusPx
        );
        g.addColorStop(0, "rgba(248, 113, 113, 0.25)");
        g.addColorStop(1, "rgba(248, 113, 113, 0.02)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(248, 113, 113, 0.85)";
        ctx.lineWidth = Math.max(2, size * 0.15);
        ctx.setLineDash([size * 0.6, size * 0.4]);
        ctx.beginPath();
        ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 渲染所有苹果及其倒计时
    if (game.foods && game.foods.length) {
      for (const apple of game.foods) {
        const fx = apple.x * size;
        const fy = apple.y * size;
        const centerX = fx + size / 2;
        const centerY = fy + size / 2;
        const radius = size * 0.3;

        let fillColor = "#f97316"; // 普通苹果
        if (apple.kind === "special") {
          if (game.mainSnake && apple.ownerId === game.mainSnake.id) {
            // 只有出牌人能看出真/假：真苹果绿色，假苹果红色
            fillColor = apple.isReal ? "#22c55e" : "#ef4444";
          } else {
            // 其他玩家（包括观战者视角的 AI）看到的都是统一的金色苹果
            fillColor = "#facc15";
          }
        }

        ctx.save();
        ctx.fillStyle = fillColor;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.fill();

        // 苹果柄
        ctx.fillStyle = "#22c55e";
        ctx.fillRect(
          centerX - size * 0.07,
          centerY - radius - size * 0.15,
          size * 0.14,
          size * 0.25
        );

        // 高光
        ctx.fillStyle = "rgba(248, 250, 252, 0.45)";
        ctx.beginPath();
        ctx.arc(
          centerX - size * 0.12,
          centerY - size * 0.1,
          size * 0.08,
          0,
          Math.PI * 2
        );
        ctx.fill();

        // 倒计时数字（显示剩余秒数，向上取整）
        const secondsLeft = Math.max(0, Math.ceil(apple.remainingTimeMs / 1000));
        ctx.fillStyle = "rgba(15, 23, 42, 0.95)";
        ctx.font = `${Math.floor(size * 0.45)}px system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(secondsLeft), centerX, centerY);

        ctx.restore();
      }
    }

    // 在飞机动画阶段，为被攻击的蛇添加原地旋转效果
    let planeSkillSnapshot = null;
    if (game.currentPlaneSkill && game.currentPlaneSkill.phase === "animation") {
      planeSkillSnapshot = game.currentPlaneSkill;
    }

    // 渲染蛇
    for (const snake of game.snakes) {
      if (!snake.alive) continue;

      let isPlaneVictim = false;
      let rotationAngle = 0;
      let centerCellX = 0;
      let centerCellY = 0;

      if (planeSkillSnapshot) {
        const victimInfo = planeSkillSnapshot.victims.find(
          (v) => v.snakeId === snake.id
        );
        if (victimInfo) {
          const t = Math.min(
            planeSkillSnapshot.elapsedMs /
              (planeSkillSnapshot.animationDurationMs || 1),
            1
          );
          // 让被攻击的蛇围绕自身中心原地旋转多圈
          const turns = 2.5;
          rotationAngle =
            turns * Math.PI * 2 * t + victimInfo.animationOffset * 0.3;

          // 以整条蛇的几何中心作为旋转枢轴
          let sumX = 0;
          let sumY = 0;
          for (const seg of snake.segments) {
            sumX += seg.x;
            sumY += seg.y;
          }
          const count = snake.segments.length || 1;
          centerCellX = sumX / count;
          centerCellY = sumY / count;
          isPlaneVictim = true;
        }
      }

      if (isPlaneVictim) {
        ctx.save();
        const pivotX = (centerCellX + 0.5) * size;
        const pivotY = (centerCellY + 0.5) * size;
        ctx.translate(pivotX, pivotY);
        ctx.rotate(rotationAngle);
      }

      const drawnCards = snake.cards;

      for (let i = snake.segments.length - 1; i >= 0; i--) {
        const seg = snake.segments[i];
        let sx;
        let sy;
        if (isPlaneVictim) {
          sx = (seg.x - centerCellX) * size;
          sy = (seg.y - centerCellY) * size;
        } else {
          sx = seg.x * size;
          sy = seg.y * size;
        }

        const t = i / (snake.segments.length - 1 || 1);
        const startColor = snake.color.head
          .match(/#(..)(..)(..)/)
          .slice(1)
          .map((v) => parseInt(v, 16));
        const endColor = snake.color.body
          .match(/#(..)(..)(..)/)
          .slice(1)
          .map((v) => parseInt(v, 16));
        const r = Math.round(startColor[0] + (endColor[0] - startColor[0]) * (1 - t));
        const g = Math.round(startColor[1] + (endColor[1] - startColor[1]) * (1 - t));
        const b = Math.round(startColor[2] + (endColor[2] - startColor[2]) * (1 - t));

        // 如果蛇被高亮（发起顺子技能），添加发光效果
        if (snake.isHighlighted && i === 0) {
          ctx.save();
          ctx.shadowColor = "#fbbf24";
          ctx.shadowBlur = size * 0.8;
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.95)`;
          const padding = size * 0.12;
          ctx.beginPath();
          roundRectPath(
            ctx,
            sx + padding,
            sy + padding,
            size - padding * 2,
            size - padding * 2,
            size * 0.2
          );
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.95)`;
          const padding = size * 0.12;
          ctx.beginPath();
          roundRectPath(
            ctx,
            sx + padding,
            sy + padding,
            size - padding * 2,
            size - padding * 2,
            size * 0.2
          );
          ctx.fill();
        }

        if (i > 0 && drawnCards.length) {
          const cardIndex = (i - 1) % drawnCards.length;
          const card = drawnCards[cardIndex];
          const isRed = card.suit === "♥" || card.suit === "♦";
          ctx.save();

          ctx.fillStyle = isRed ? "#fecaca" : "#f9fafb";
          ctx.font = `${Math.floor(size * 0.4)}px system-ui`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(card.rank, sx + size / 2, sy + size * 0.56);
          ctx.fillStyle = isRed ? "#fb7185" : "#0f172a";
          ctx.font = `${Math.floor(size * 0.3)}px system-ui`;
          ctx.fillText(card.suit, sx + size / 2, sy + size * 0.28);
          ctx.restore();
        }

        if (i === 0) {
          const eyeOffsetX = snake.direction.x === 0 ? size * 0.15 : 0;
          const eyeOffsetY = snake.direction.y === 0 ? size * 0.15 : 0;
          const baseX = sx + size / 2;
          const baseY = sy + size / 2;

          const dx = snake.direction.x;
          const dy = snake.direction.y;

          const ex1 = baseX + (dx === 0 ? -eyeOffsetX : 0);
          const ey1 = baseY + (dy === 0 ? -eyeOffsetY : 0);
          const ex2 = baseX + (dx === 0 ? eyeOffsetX : 0);
          const ey2 = baseY + (dy === 0 ? eyeOffsetY : 0);

          const pupilShiftX = dx * size * 0.12;
          const pupilShiftY = dy * size * 0.12;

          ctx.fillStyle = "#f9fafb";
          ctx.beginPath();
          ctx.arc(ex1, ey1, size * 0.12, 0, Math.PI * 2);
          ctx.arc(ex2, ey2, size * 0.12, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = "#020617";
          ctx.beginPath();
          ctx.arc(
            ex1 + pupilShiftX,
            ey1 + pupilShiftY,
            size * 0.06,
            0,
            Math.PI * 2
          );
          ctx.arc(
            ex2 + pupilShiftX,
            ey2 + pupilShiftY,
            size * 0.06,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }

      if (isPlaneVictim) {
        ctx.restore();
      }

      // 已按需求取消蛇头速度增减飘字展示，避免在画面中直接显示速度影响效果
    }

    // 渲染扣血飘字（红色"-伤害值"）
    if (game.damageTexts && game.damageTexts.length) {
      ctx.save();
      ctx.font = `${Math.floor(size * 0.7)}px system-ui`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const dt of game.damageTexts) {
        const progress = Math.min(dt.elapsedMs / dt.durationMs, 1);
        const alpha = 1 - progress;
        if (alpha <= 0) continue;
        const px = (dt.x + 0.5) * size;
        const baseY = (dt.y + 0.3) * size;
        const offsetY = -progress * size * 1.2;
        ctx.fillStyle = `rgba(248, 113, 113, ${alpha})`;
        ctx.fillText(`-${dt.value}`, px, baseY + offsetY);
      }
      ctx.restore();
    }
  }
}
