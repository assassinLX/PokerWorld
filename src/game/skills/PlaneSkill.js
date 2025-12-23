import { DAMAGE_MULTIPLIERS, getCardValue } from "../../core/constants.js";

/**
 * PlaneSkill：飞机/炸弹第一阶段（小鸟抓取 + 掉落动画 + 选牌展示）
 *
 * 状态存储：
 * - 仍沿用 `game.currentPlaneSkill`（保守迁移，避免改动渲染与 UI 的读取路径）。
 *
 * 设计说明（保守迁移）：
 * - 该技能包含“立刻转移牌/改蛇身长度”的副作用，以及“动画结束后统一结算伤害”的延迟副作用。
 * - 本模块负责：构造技能状态、逐帧推进、以及在 UI 关闭时收尾。
 */
export class PlaneSkill {
  /**
   * @param {any} game SnakeGame
   */
  constructor(game) {
    this.game = game;
  }

  /**
   * 启动飞机技能。
   *
   * @param {any} caster
   * @param {any[]} cards
   * @param {boolean} isFromBomb
   */
  start(caster, cards, isFromBomb = false) {
    const game = this.game;
    if (!game) return;
    if (!caster || !cards || !cards.length) return;

    const planeCard = cards[0];
    const planeRank = planeCard && planeCard.rank;
    const planeValue = planeRank ? getCardValue(planeRank) : 0;
    if (!planeRank || planeValue <= 0) {
      game.ui.setStatus("飞机出牌失败：无效点数");
      if (game.executingPlayActionId && typeof game._resolvePlayActionById === "function") {
        game._resolvePlayActionById(game.executingPlayActionId);
      }
      return;
    }

    const victims = game.snakes.filter((s) => s.alive && s.id !== caster.id);
    if (!victims.length) {
      game.ui.setStatus("没有其他玩家可供小鸟捕获");
      if (game.executingPlayActionId && typeof game._resolvePlayActionById === "function") {
        game._resolvePlayActionById(game.executingPlayActionId);
      }
      return;
    }

    const victimsInfo = [];
    const casterName = caster.isMain ? "主玩家" : "AI玩家";
    const fromBomb = !!isFromBomb;

    for (const vSnake of victims) {
      const handSnapshot = Array.isArray(vSnake.hand) ? vSnake.hand.slice() : [];

      let chosenCard = null;
      if (handSnapshot.length) {
        chosenCard = handSnapshot.reduce((best, c) => {
          if (!best) return c;
          return getCardValue(c.rank) > getCardValue(best.rank) ? c : best;
        }, null);
      }

      const handCount = handSnapshot.length;
      let damage = 0;
      let formulaText = "";

      // 获取配置的倍率
      const multiplier = fromBomb ? DAMAGE_MULTIPLIERS.BOMB : DAMAGE_MULTIPLIERS.PLANE;

      if (handCount > 0) {
        damage = Math.floor(planeValue * handCount * multiplier);
        formulaText = `伤害 = 飞机点数 ${planeValue} × 手牌数量 ${handCount} × 倍率 ${multiplier} = ${damage}`;
      } else {
        // 当被伤害玩家手中无牌时，伤害 = 飞机点数
        damage = Math.floor(planeValue * multiplier);
        formulaText = `伤害 = 飞机点数 ${planeValue} × 倍率 ${multiplier} = ${damage}`;
      }

      victimsInfo.push({
        snakeId: vSnake.id,
        isMain: vSnake.isMain,
        name: vSnake.isMain ? "主玩家" : "AI玩家",
        chosenCard,
        damage,
        formulaText,
        handSnapshot,
        dropApplied: false,
        animationOffset: Math.random() * Math.PI * 2,
      });
    }

    game.currentPlaneSkill = {
      casterId: caster.id,
      casterName,
      planeRank,
      planeValue,
      victims: victimsInfo,
      phase: "animation", // animation -> selection -> done
      elapsedMs: 0,
      animationDurationMs: 2500,
      isFromBomb: fromBomb,
      // 关联当前正在执行的出牌动作（用于跨多帧技能完成时 resolve 出牌队列）
      sourceActionId: game.executingPlayActionId || null,
    };

    // 预先完成牌的转移（从受害者手中拿走被抽中的牌），
    // 施法者获得的牌必须通过各自的牌库抽取；伤害在动画结束时统一结算
    let gainedCount = 0;

    // 施法者对应的牌库：主玩家使用 playerDeck，AI 使用 aiDeck
    const casterDeck = caster.isMain ? game.playerDeck : game.aiDeck;

    for (const info of victimsInfo) {
      const chosenCard = info.chosenCard;
      if (!chosenCard) continue;
      const victimSnake = game.snakes.find((s) => s.id === info.snakeId);
      if (!victimSnake) continue;

      if (Array.isArray(victimSnake.hand)) {
        const handIndex = victimSnake.hand.indexOf(chosenCard);
        if (handIndex !== -1) {
          victimSnake.hand.splice(handIndex, 1);
        }
      }
      if (Array.isArray(victimSnake.cards) && victimSnake.cards.length) {
        const bodyIndex = victimSnake.cards.indexOf(chosenCard);
        if (bodyIndex !== -1) {
          victimSnake.cards.splice(bodyIndex, 1);
        }
      }
      // 视觉效果：被抓走一张牌，蛇身缩短一格
      game._shrinkSnakeBySegments(victimSnake, 1);
      game._recalculateDerivedStatsForSnake(victimSnake);

      // 只有当施法者的牌库仍有剩余牌时，才为其额外发放牌
      let gainedCard = null;
      if (
        casterDeck &&
        typeof casterDeck.draw === "function" &&
        Array.isArray(casterDeck.cards) &&
        casterDeck.cards.length
      ) {
        // 尝试从施法者的牌库中抽取与 chosenCard 最接近的牌，找不到则从牌库随机抽取一张
        gainedCard = game._drawPreferredFromDeck(casterDeck, chosenCard) || casterDeck.draw();
      }

      if (gainedCard) {
        caster.hand.push(gainedCard);
        caster.cards.push(gainedCard);
        gainedCount++;
      }
    }

    if (gainedCount > 0) {
      game._growSnakeBySegments(caster, gainedCount);
      game._recalculateDerivedStatsForSnake(caster);
    }

    game.ui.setStatus(
      `${casterName}打出飞机 ${planeRank}${planeRank}${planeRank}！小鸟叼起其他玩家，从高空摔下前先绕场一圈`
    );
  }

  /**
   * 逐帧推进飞机技能。
   *
   * @param {number} delta
   */
  update(delta) {
    const game = this.game;
    if (!game) return;

    const skill = game.currentPlaneSkill;
    if (!skill || skill.phase === "done") return;

    if (skill.phase === "animation") {
      skill.elapsedMs += delta;
      if (skill.elapsedMs >= skill.animationDurationMs) {
        // 动画结束：为所有受害者结算伤害，然后进入选牌展示阶段
        for (const info of skill.victims) {
          if (info.dropApplied) continue;
          const victimSnake = game.snakes.find((s) => s.id === info.snakeId && s.alive);
          if (!victimSnake) continue;
          if (info.damage && info.damage > 0) {
            // 飞机 / 炸弹第一阶段：伤害来源为施法者
            const casterSnake = game.snakes.find((s) => s.id === skill.casterId && s.alive) || null;
            game._applyDamageToSnake(victimSnake, info.damage, casterSnake);
          }
          info.dropApplied = true;
        }

        skill.phase = "selection";

        if (game.ui && typeof game.ui.showPlaneSelection === "function") {
          game.ui.showPlaneSelection(skill, () => {
            // 仍通过 SnakeGame 的同名入口收尾，保证外部调用点不变
            game._finishPlaneSkill();
          });
        }
      }
      return;
    }

    if (skill.phase === "selection") {
      // 选牌展示阶段完全由 UI 控制关闭，这里无需逐帧逻辑
      return;
    }
  }

  /**
   * 收尾：关闭 UI，并在炸弹情况下触发第二阶段（顺子跑圈）。
   */
  finish() {
    const game = this.game;
    if (!game) return;

    const skill = game.currentPlaneSkill;
    if (!skill) return;

    if (game.ui && typeof game.ui.hidePlaneSelection === "function") {
      game.ui.hidePlaneSelection();
    }

    // 如果是炸弹触发的飞机，关闭结算界面后进入顺子跑圈第二阶段
    if (skill.isFromBomb) {
      game._enqueueBombStraightSkill(skill);
      game.ui.setStatus("炸弹第一阶段（飞机伤害）结算完成，进入跑圈追加伤害");
      // 注意：炸弹的出牌动作要等第二阶段顺子 complete 才 resolve
    } else {
      game.ui.setStatus("飞机技能结算完成");
      if (skill.sourceActionId && typeof game._resolvePlayActionById === "function") {
        game._resolvePlayActionById(skill.sourceActionId);
      }
    }

    game.currentPlaneSkill = null;
  }
}
