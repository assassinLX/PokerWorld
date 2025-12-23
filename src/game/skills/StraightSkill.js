import { SKILL_TIMING_CONFIG, getCardValue } from "../../core/constants.js";

/**
 * StraightSkill：顺子/炸弹第二阶段（跑马灯控制 + 抽牌界面）
 *
 * 状态存储：
 * - 仍沿用 SnakeGame 上的字段（保守迁移，避免改动其它系统的读取路径）：
 *   - `game.straightSkillQueue`
 *   - `game.currentStraightSkill`
 *   - `game.isProcessingStraight`
 * - 受害者控制态仍标记在 Snake 上：`snake.isControlledByStraight`
 *
 * 设计说明（保守迁移）：
 * - 本模块只负责“顺子跑圈技能”的生命周期：出队 -> 初始化 -> 逐帧推进 -> 弹出抽牌 UI -> 结算发牌 -> 清理状态。
 * - 与其它技能的协作保持原样：炸弹第一阶段由 PlaneSkill 结算后，通过 `game._enqueueBombStraightSkill()` 把技能塞入队列。
 */
export class StraightSkill {
  /**
   * @param {any} game SnakeGame（保守迁移：直接依赖其方法与字段）
   */
  constructor(game) {
    this.game = game;
  }

  /**
   * 生成地图边界的顺时针路径（用于跑马灯）。
   *
   * @returns {{x:number,y:number}[]}
   */
  generateBoundaryPath() {
    const game = this.game;
    const path = [];
    const maxX = game.gridWidth - 1;
    const maxY = game.gridHeight - 1;

    // 顶边：从左上角到右上角
    for (let x = 0; x <= maxX; x++) {
      path.push({ x, y: 0 });
    }

    // 右边：从右上角到右下角（不包括右上角）
    for (let y = 1; y <= maxY; y++) {
      path.push({ x: maxX, y });
    }

    // 底边：从右下角到左下角（不包括右下角）
    for (let x = maxX - 1; x >= 0; x--) {
      path.push({ x, y: maxY });
    }

    // 左边：从左下角到左上角（不包括左下角和左上角）
    for (let y = maxY - 1; y >= 1; y--) {
      path.push({ x: 0, y });
    }

    return path;
  }

  /**
   * 找到蛇头在边界路径上最近的位置索引。
   *
   * @param {any} snake
   * @param {{x:number,y:number}[]} path
   */
  findNearestPathIndex(snake, path) {
    const head = snake.head();
    let minDist = Infinity;
    let bestIndex = 0;

    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      const dist = Math.abs(p.x - head.x) + Math.abs(p.y - head.y);
      if (dist < minDist) {
        minDist = dist;
        bestIndex = i;
      }
    }

    return bestIndex;
  }

  /**
   * 每帧推进顺子技能队列。
   *
   * @param {number} delta
   */
  processQueue(delta) {
    const game = this.game;
    if (!game) return;

    // 如果当前没有正在执行的技能，从队列中取出下一个
    if (!game.currentStraightSkill && game.straightSkillQueue.length > 0) {
      game.currentStraightSkill = game.straightSkillQueue.shift();
      game.currentStraightSkill.status = "active";
      game.isProcessingStraight = true;

      // 初始化跑马灯状态
      this.init(game.currentStraightSkill);
    }

    // 如果有正在执行的技能，更新它
    if (game.currentStraightSkill && game.currentStraightSkill.status === "active") {
      this.updateSkill(game.currentStraightSkill, delta);
    }
  }

  /**
   * 初始化顺子技能。
   *
   * @param {any} skill
   */
  init(skill) {
    const game = this.game;

    const boundaryPath = this.generateBoundaryPath();
    const stepsPerLap = boundaryPath.length;

    // 计算每步的时间间隔，使总时长控制在5秒内
    const totalDuration = 5000; // 5秒
    const totalStepsNeeded = stepsPerLap * skill.laps;
    const stepInterval = totalDuration / totalStepsNeeded;

    skill.boundaryPath = boundaryPath;
    skill.stepsPerLap = stepsPerLap;
    skill.stepInterval = stepInterval;
    skill.elapsedTime = 0;
    skill.showLotteryUI = false;
    skill.lotteryTimer = 0;
    skill.lotteryDuration = SKILL_TIMING_CONFIG.LOTTERY_COUNTDOWN_SEC * 1000;
    skill.selectedCards = null;

    // 标记本次顺子是否造成过实际伤害 / 是否触发过舍牌提示，以及跑圈后的等待状态
    skill.hadDamage = false;
    skill.hadDiscardTips = false;
    skill.postRunPhase = false;
    skill.postRunElapsed = 0;
    skill.waitingForDamageTextsToClear = false;

    // 为每个受害者初始化状态
    for (const victim of skill.victims) {
      const snake = game.snakes.find((s) => s.id === victim.snakeId);
      if (!snake || !snake.alive) continue;

      // 找到蛇头在边界路径上最近的位置
      const startIndex = this.findNearestPathIndex(snake, boundaryPath);

      victim.pathIndex = startIndex;
      victim.stepTimer = 0;
      victim.currentLap = 0;
      victim.stepsInCurrentLap = 0;
      victim.totalDamage = 0;
      victim.isControlled = true;

      // 标记蛇被控制
      snake.isControlledByStraight = true;
    }

    // 高亮显示发起者
    const caster = game.snakes.find((s) => s.id === skill.casterId);
    if (caster) {
      caster.isHighlighted = true;
    }

    game.ui.setStatus(`${skill.casterName}的顺子技能生效！其他玩家被限制在边界`);
  }

  /**
   * 更新顺子技能。
   *
   * @param {any} skill
   * @param {number} delta
   */
  updateSkill(skill, delta) {
    const game = this.game;

    skill.elapsedTime += delta;

    // 如果正在显示抽奖界面
    if (skill.showLotteryUI) {
      skill.lotteryTimer += delta;

      // 抽奖界面持续指定时间后关闭
      if (skill.lotteryTimer >= skill.lotteryDuration) {
        this.closeLotteryUI(skill);
        this.complete(skill);
      }
      return;
    }

    // 更新每个受害者的位置
    let allCompleted = true;

    for (const victim of skill.victims) {
      if (!victim.isControlled) continue;

      const snake = game.snakes.find((s) => s.id === victim.snakeId);
      if (!snake || !snake.alive) {
        victim.isControlled = false;
        continue;
      }

      // 检查是否完成所有圈数
      if (victim.currentLap >= skill.laps) {
        victim.isControlled = false;
        snake.isControlledByStraight = false;
        continue;
      }

      allCompleted = false;

      // 更新步进计时器
      victim.stepTimer += delta;

      // 如果到达下一步的时间
      while (victim.stepTimer >= skill.stepInterval) {
        victim.stepTimer -= skill.stepInterval;

        // 移动到下一个位置
        victim.pathIndex = (victim.pathIndex + 1) % skill.boundaryPath.length;

        const newPos = skill.boundaryPath[victim.pathIndex];

        // 更新蛇的位置（头进尾出）
        snake.segments.unshift({ x: newPos.x, y: newPos.y });
        snake.segments.pop();

        // 记录在当前圈内已经走过的步数，用于精确控制"整圈"
        victim.stepsInCurrentLap = (victim.stepsInCurrentLap || 0) + 1;

        // 检查是否完成一圈：累计步数达到一整圈长度
        if (victim.stepsInCurrentLap >= skill.stepsPerLap && victim.currentLap < skill.laps) {
          victim.currentLap++;
          victim.stepsInCurrentLap = 0;
          victim.totalDamage += skill.damagePerLap;

          // 造成伤害（顺子 / 炸弹顺子追加伤害），来源为施法者
          const casterSnake = game.snakes.find((s) => s.id === skill.casterId && s.alive) || null;
          // 顺子结算期间打上上下文标记，方便舍牌策略识别
          game._isStraightContext = true;
          const killed = game._applyDamageToSnake(snake, skill.damagePerLap, casterSnake);
          game._isStraightContext = false;
          if (killed) {
            victim.isControlled = false;
            snake.isControlledByStraight = false;
          }
        }
      }
    }

    // 所有受害者的跑圈动画完成后，根据是否造成伤害 / 舍牌来控制抽牌界面弹出的节奏
    if (allCompleted) {
      // 累加结算后的等待时间
      skill.postRunElapsed = (skill.postRunElapsed || 0) + delta;

      // 仅当顺子由主玩家打出时，才采用“跑马灯 → 飘字 → 延时弹出选牌界面”的节奏；
      // AI 打出的顺子仍沿用原有逻辑，避免拖慢整体节奏。
      if (!skill.casterIsMain) {
        this.showLotteryUI(skill);
        return;
      }

      // 是否仍有本次顺子造成的掉血飘字在屏幕上
      const hasActiveDamageText = Array.isArray(game.damageTexts) && game.damageTexts.length > 0;

      // 3）若本次顺子没有造成任何伤害且未触发舍牌（例如目标在跑圈前已死亡），
      //    只需稍作停顿，避免画面突然切换
      if (!skill.hadDamage && !skill.hadDiscardTips) {
        if (skill.postRunElapsed < (SKILL_TIMING_CONFIG.DELAY_NO_DAMAGE_MS || 500)) {
          return;
        }
        this.showLotteryUI(skill);
        return;
      }

      // 如果本次顺子造成了伤害或触发了舍牌策略，则需要先让掉血飘字/提示完全播放完毕，
      // 再开始额外的等待计时。
      // 优化：仅检查是否还有飘字。如果飘字由于某种原因卡住，设定一个最大等待时间（例如3秒）作为兜底
      const maxWaitMs = 3000;
      if (hasActiveDamageText && skill.postRunElapsed < maxWaitMs) {
        return;
      }

      // 2）只掉血但未触发舍牌策略：跑马灯 + 掉血飘字结束后，再额外等待配置的时间再展示选牌界面
      if (skill.hadDamage && !skill.hadDiscardTips) {
        if (skill.postRunElapsed < (SKILL_TIMING_CONFIG.DELAY_AFTER_DAMAGE_MS || 1500)) {
          return;
        }
        this.showLotteryUI(skill);
        return;
      }

      // 1）触发了舍牌策略：跑马灯 + 掉血飘字/舍牌提示结束后，再额外等待配置的时间再展示选牌界面
      if (skill.hadDiscardTips) {
        if (skill.postRunElapsed < (SKILL_TIMING_CONFIG.DELAY_AFTER_DISCARD_MS || 1500)) {
          return;
        }
        this.showLotteryUI(skill);
        return;
      }
    }
  }

  /**
   * 显示抽奖界面（主玩家交互；AI 自动抽牌）。
   *
   * @param {any} skill
   */
  showLotteryUI(skill) {
    const game = this.game;

    skill.showLotteryUI = true;
    skill.lotteryTimer = 0;

    // 记录施法者当前的手牌快照，避免其手牌被抽牌界面的背景遮挡
    const casterSnake = game.snakes.find((s) => s.id === skill.casterId);
    skill.casterHandForUi = casterSnake && Array.isArray(casterSnake.hand) ? casterSnake.hand.slice() : [];

    // 记录每个受害者当前的手牌快照，方便在 UI 中完整展示「可被抽取的牌」
    const victimHandsForUi = [];

    for (const victim of skill.victims) {
      const snake = game.snakes.find((s) => s.id === victim.snakeId);
      if (!snake || !snake.alive || !Array.isArray(snake.hand) || !snake.hand.length) {
        victimHandsForUi.push([]);
        continue;
      }
      // 使用 slice() 记录当前手牌快照，但暂时不真正从手牌中移除任何牌
      victimHandsForUi.push(snake.hand.slice());
    }

    // 保存给 UI 使用
    skill.victimHandsForUi = victimHandsForUi;
    // 为每个受害者单独记录玩家选择的牌；长度与 victims 一致
    skill.chosenCardsPerVictim = new Array(skill.victims.length).fill(null);
    // 兼容旧字段，不再用于关闭逻辑
    skill.chosenCardInfo = null;

    // 只有当发起者是主玩家时，才提供交互式选牌功能
    const isCasterMain = game.mainSnake && skill.casterId === game.mainSnake.id;
    const onSelectCard = isCasterMain
      ? (victimIndex, cardIndex, isSelected) => {
          this.onLotteryCardChosen(skill, victimIndex, cardIndex, isSelected);
        }
      : null;

    // 主玩家才有"确认抽牌"按钮
    const onConfirmSelection = isCasterMain
      ? () => {
          this.onLotteryConfirm(skill);
        }
      : null;

    // 若为 AI 发起的顺子，则不展示抽奖界面，直接自动抽牌
    if (!isCasterMain) {
      this.closeLotteryUI(skill);
      this.complete(skill);
      return;
    }

    // 显示抽奖界面
    game.ui.showLotteryUI(skill, onSelectCard, onConfirmSelection);
  }

  /**
   * 玩家在抽奖界面中主动选择/取消选择某张牌。
   */
  onLotteryCardChosen(skill, victimIndex, cardIndex, isSelected) {
    if (!skill || skill.status !== "active" || !skill.showLotteryUI) return;
    if (!Array.isArray(skill.victimHandsForUi)) return;
    const victimHand = skill.victimHandsForUi[victimIndex];
    if (!victimHand || !victimHand[cardIndex]) return;

    if (!Array.isArray(skill.chosenCardsPerVictim)) {
      skill.chosenCardsPerVictim = new Array(skill.victims.length).fill(null);
    }

    if (!isSelected) {
      // 取消选择该受害者的牌
      skill.chosenCardsPerVictim[victimIndex] = null;
      return;
    }

    // 为该受害者记录当前选中的牌（同一受害者始终只有一张被选中）
    const card = victimHand[cardIndex];
    skill.chosenCardsPerVictim[victimIndex] = card;
  }

  /**
   * 玩家点击"确认抽牌"按钮时触发：立即根据当前选择（未选则自动补全）发放牌并结束本次顺子技能。
   */
  onLotteryConfirm(skill) {
    if (!skill || !skill.showLotteryUI || skill.status !== "active") return;
    this.closeLotteryUI(skill);
    this.complete(skill);
  }

  /**
   * 判断是否所有具有手牌的受害者都已经被选择过牌。
   */
  haveAllSelectableVictimsChosen(skill) {
    if (!skill || !Array.isArray(skill.victimHandsForUi)) return true;
    const hands = skill.victimHandsForUi;
    const chosen = Array.isArray(skill.chosenCardsPerVictim) ? skill.chosenCardsPerVictim : [];

    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i] || [];
      // 没有手牌的受害者跳过
      if (!hand.length) continue;
      // 有手牌但尚未被选中
      if (!chosen[i]) return false;
    }
    return true;
  }

  /**
   * 关闭抽奖界面，并根据选择结算抽牌（从受害者移除牌；为施法者通过牌库规则发放牌）。
   */
  closeLotteryUI(skill) {
    const game = this.game;

    if (!skill) {
      game.ui.hideLotteryUI();
      return;
    }

    const hands = Array.isArray(skill.victimHandsForUi) ? skill.victimHandsForUi : [];
    const chosen = Array.isArray(skill.chosenCardsPerVictim) ? skill.chosenCardsPerVictim : [];

    // 找到仍然存活的施法者
    const caster = game.snakes.find((s) => s.id === skill.casterId && s.alive);

    // 顺子/炸弹顺子抽牌上限：只能抽点数≤drawLimitValue的牌
    const drawLimitValue = skill.drawLimitValue || 0;

    // 为每个受害者各抽取一张牌：优先使用玩家选择的牌，否则自动选出该受害者手牌中的最大点数牌
    for (let vIdx = 0; vIdx < skill.victims.length; vIdx++) {
      const victimMeta = skill.victims[vIdx];
      const victimSnake = victimMeta ? game.snakes.find((s) => s.id === victimMeta.snakeId) : null;
      const handSnapshot = hands[vIdx] || [];

      // 若该受害者当前没有任何手牌，则记录一次“欠牌”给施法者
      if (!handSnapshot.length) {
        if (caster && victimSnake && victimSnake !== caster) {
          if (!Array.isArray(victimSnake.pendingOwedTo)) {
            victimSnake.pendingOwedTo = [];
          }
          victimSnake.pendingOwedTo.push(caster.id);
        }
        continue;
      }

      // 在受击者手牌中筛选出点数≤limit的候选牌
      const candidates =
        drawLimitValue > 0
          ? handSnapshot.filter((c) => getCardValue(c.rank) <= drawLimitValue)
          : handSnapshot.slice();

      // 如果有上限且筛完为空，说明“对方有牌但都太大”，本次对该目标不抽牌，改为记一张欠牌
      if (drawLimitValue > 0 && candidates.length === 0) {
        if (caster && victimSnake && victimSnake !== caster) {
          if (!Array.isArray(victimSnake.pendingOwedTo)) {
            victimSnake.pendingOwedTo = [];
          }
          victimSnake.pendingOwedTo.push(caster.id);
        }
        continue;
      }

      let card = chosen[vIdx] || null;

      // 若玩家未对该受害者做出选择，则自动从候选集中选择点数最大的牌
      if (!card) {
        let bestCard = null;
        let bestValue = -1;
        const pool = candidates.length ? candidates : handSnapshot;
        pool.forEach((c) => {
          const value = getCardValue(c.rank);
          if (value > bestValue) {
            bestValue = value;
            bestCard = c;
          }
        });
        card = bestCard;
      }

      if (!card) continue;

      // 安全兜底：若玩家手动选中的牌超出上限，则不从该目标抽牌，直接标记欠牌
      const chosenValue = getCardValue(card.rank);
      if (drawLimitValue > 0 && chosenValue > drawLimitValue) {
        if (caster && victimSnake && victimSnake !== caster) {
          if (!Array.isArray(victimSnake.pendingOwedTo)) {
            victimSnake.pendingOwedTo = [];
          }
          victimSnake.pendingOwedTo.push(caster.id);
        }
        continue;
      }

      // 原始从受害者手中抽到的那张牌（用于从受害者手牌/蛇身中移除）
      const originalCard = card;

      // 实际发给施法者的牌：必须通过施法者所属的牌库获取
      let cardToGive = null;
      const deck = caster && caster.isMain ? game.playerDeck : game.aiDeck;

      if (deck && typeof deck.draw === "function" && Array.isArray(deck.cards) && deck.cards.length) {
        // 先按“同点数同花色>同点数不同花色”的规则从施法者牌库抽牌，找不到再随机一张
        let gained = game._drawPreferredFromDeck(deck, originalCard);
        if (!gained) {
          gained = deck.draw();
        }
        cardToGive = gained || null;
      }

      // 对应牌库已空或抽牌失败时，本次抽牌只会从受害者那里拿走牌，不会再为施法者增加新牌
      if (caster && cardToGive) {
        game._handleCardEffect(caster, cardToGive);
      }


      // 从对应受害者的手牌与蛇身展示牌中移除"原始被抽走的牌"
      if (victimSnake) {
        if (Array.isArray(victimSnake.hand)) {
          const idx = victimSnake.hand.indexOf(originalCard);
          if (idx !== -1) {
            victimSnake.hand.splice(idx, 1);
          }
        }
        if (Array.isArray(victimSnake.cards) && victimSnake.cards.length) {
          const bodyIdx = victimSnake.cards.indexOf(originalCard);
          if (bodyIdx !== -1) {
            victimSnake.cards.splice(bodyIdx, 1);
          }
        }
        // 视觉效果：被抽走一张牌，蛇身缩短一格
        game._shrinkSnakeBySegments(victimSnake, 1);
        game._recalculateDerivedStatsForSnake(victimSnake);
      }
    }



    skill.showLotteryUI = false;
    game.ui.hideLotteryUI();
  }

  /**
   * 完成顺子技能：清除高亮与控制状态，恢复 SnakeGame 的主循环。
   */
  complete(skill) {
    const game = this.game;

    skill.status = "completed";

    // 取消发起者的高亮
    const caster = game.snakes.find((s) => s.id === skill.casterId);
    if (caster) {
      caster.isHighlighted = false;
    }

    // 确保所有受害者的控制状态被清除
    for (const victim of skill.victims) {
      const snake = game.snakes.find((s) => s.id === victim.snakeId);
      if (snake) {
        snake.isControlledByStraight = false;
      }
    }

    game.currentStraightSkill = null;
    game.isProcessingStraight = false;

    // 顺子（含炸弹第二阶段）结束后，才算对应的出牌动作真正结算完成
    if (skill.sourceActionId && typeof game._resolvePlayActionById === "function") {
      game._resolvePlayActionById(skill.sourceActionId);
    }

    game.ui.setStatus("顺子技能结束");
  }
}
