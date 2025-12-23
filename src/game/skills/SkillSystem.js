/**
 * SkillSystem：技能调度器（保守拆分第一步）
 *
 * 目标：
 * - 把主循环里“技能更新的时序”集中到一个地方，便于后续逐步把飞机/顺子/炸弹的实现迁移出 `SnakeGame`。
 *
 * 重要约束（保守迁移）：
 * - 不改变结算顺序：仍然保持 `顺子队列推进 -> 飞机技能更新` 的相对顺序。
 * - 不改变暂停逻辑：`SnakeGame._update()` 中关于 `isProcessingStraight` 的暂停仍由 SnakeGame 决定。
 */
export class SkillSystem {
  /**
   * @param {any} game SnakeGame 实例（保守迁移：临时直接依赖原方法与字段）
   */
  constructor(game) {
    this.game = game;
  }

  /**
   * 每帧推进技能系统。
   *
   * 注意：这里不处理“出牌动作队列”，出牌动作仍由 SnakeGame 统一按时间顺序结算，
   * 技能系统只负责推进“已触发的技能状态机”。
   *
   * @param {number} delta 本帧耗时（毫秒）
   */
  update(delta) {
    const game = this.game;
    if (!game) return;

    // 处理顺子技能队列（跑马灯）
    game._processStraightSkillQueue(delta);

    // 更新飞机技能（小鸟抓取 + 掉落动画 + 选牌展示）
    if (game.currentPlaneSkill) {
      game._updatePlaneSkill(delta);
    }
  }
}
