# Battle strategies

Open **Configs → Battle strategies**. Select a world and one of the ten styles to inspect its assignments. Browsing these selectors does not change the active style, world, or rules.

Persistent shows General, Arena, Item World, Encounter, and Grindfest. Ring of Blood uses the detected style’s native Colosseum rules if present, then its General rules. Isekai shows General, Arena, Item World, Tower, and Grindfest. Each picker lists saved rules for that style and world, including groups from multi-mode files.

Automatic selection follows the detected style in the current world: scene rules first, then that style's General rules. Settings in another style's saved rules do not override detection. Each world/style/scene has one assignment; saving, adding or sorting other copies does not replace it.

To switch between imported DW Mage and Staff General rules, save both under **My configs**. Click **Use by style** on either General group. If both are available to assign, confirm the two entries in the list. When you change persona or equipment set, Arena uses the new style’s General rules unless that style has Arena rules.

The selected group becomes General for its style. The list can also fill another style with a single saved General group for this world. Choose the group yourself in **Battle strategies** if that style has several candidates or its group contains custom code. Existing assignments for other styles and scene-specific rules keep their priority.

Wind and electric staff sets on one Isekai persona both use the Staff assignment for the current scene, including Tower. To use the same rules for both sets, leave the strategy’s element on automatic. The element then follows the set’s highest spell damage bonus. An explicit element such as Wind applies to both sets while those rules are in use.

If Set 1 uses a staff for Arena and Encounter, assign both scenes under Staff. If Set 2 uses NI Mage for Grindfest, assign Grindfest under that style. You can also bind Set 2 to a single-group config. That binding fixes the group for Set 2. Switching back to an unbound Set 1 restores Staff scene selection.

- Changing a picker reveals **Assign** and **Cancel**. **Assign** records the selected rules as a snapshot for that scene; **Cancel** restores the current choice. Neither browsing nor selecting a draft changes battle behavior.
- **Use General rules** removes the scene-specific assignment. General is resolved for the same world and style.
- **No assignment** on General removes its assignment. If neither scene nor General has usable rules, automatic battle pauses with a reason.
- Existing native slots remain available under their resolved strategy names until explicitly replaced or cleared. This preserves existing automatic routing when upgrading.
- **Save** changes the library copy only. Assign the newer revision when ready; the panel marks saved changes that are not assigned yet.
- To use one General group across every style and scene in this world, choose **More → Fix this group**. Applying a scene-specific group also selects fixed rules. The choice persists after reload. **Switch to auto** resumes scene routing. Applying a whole file also exits fixed mode.

Each scene shows its strategy directly in the picker; the active scene has an **In use** marker. Desktop rows align labels and controls, while phone controls stack below their labels. Open the picker to read long names in full. The library distinguishes the current strategy from configs assigned to another scene. Deletion lists application records, fixed selections, scene assignments and loadout bindings. **Detach and delete** removes these references atomically and keeps native settings; detached scenes return to General inheritance. Assignment changes pause a battle only when its effective rules or selection change, including other tabs on the same origin or shared primary/alt storage. Other scenes, inactive General rules and identical replacement copies do not interrupt it. Explicit configuration application still pauses battle before applying.

Scene assignments belong to the PLUS library. Native JPX exports omit assignment metadata. **Export → In use** exports the actual assigned rules; full/native configuration export keeps the native slots. Custom code still requires confirmation before assignment.

## 简体中文

进入**配置管理 → 场景策略**，选择世界和流派。浏览不会切换当前执行状态。主世界显示通用、竞技场、道具界、遭遇战和压榨界。浴血擂台（RB）先用当前流派的原生浴血擂台规则，缺少时使用该流派的通用规则。异世界的场景列表以爬塔替代遭遇战。

自动选择按当前世界和识别到的流派，先用当前场景的规则，没有再用同流派的通用规则。其他流派配置中的设置不会覆盖识别结果。每个世界、流派、场景只能分配一份；新增、保存或排序其他副本不会改变分配。

要在双持战法和杖法之间换装，先在**我的配置**中导入并保存两组通用规则。在其中一组点**按流派使用**。如果两组都可以分配，确认列表中的两组即可。换人格或装备套装后，竞技场会使用新流派的竞技场规则，没有专用规则时使用该流派的通用规则。

所选配置会成为该流派的通用规则。其他流派如果在这个世界只有一份已保存的通用配置，也可以在这里一并分配。已有分配的其他流派和场景专用规则会继续生效。同一流派有多个候选，或候选含自定义代码时，请到**场景策略**中手动选择。

例如，同一人格用 Set 1 杖法打竞技场和遭遇战，用 Set 2 二天战法打压榨界。可以在法杖下分别分配竞技场、遭遇战规则，再到二天战法下分配压榨界规则。也可以把 Set 2 绑定到单组配置。绑定会在使用 Set 2 时固定该组，换回未绑定的 Set 1 即恢复杖法的场景分配。

异世界同一人格的风杖和雷杖都走法杖流派，两套装备在同一战场共用一份场景分配，爬塔也一样。如果两套打法共用规则、只需跟着装备换元素，把规则里的元素设为自动，脚本会按当前套装最高的法术伤害加成选元素。如果规则里明确指定了风，用这份规则时换雷杖也会施放风系法术。

更改选项后才显示**取消**和**分配**，点击**分配**才保存规则；**取消**恢复原选项。选择**使用通用规则**并分配后，恢复使用同世界、同流派的通用策略。通用也未分配且无可用规则时，自动战斗暂停并提示原因。升级后保留原有槽位，明确解除后不再回到该槽位。

桌面横向对齐场景与策略，手机将选项放在场景名下方。当前场景标记**使用中**；长名称可展开查看。

**保存副本**、**分配到场景**和**当前执行**分别显示。修改副本后，需要重新分配才能使用新版。若希望本世界的所有流派和场景都使用同一组通用规则，点**更多 → 固定这组规则**。应用单组场景专用规则也会进入固定模式，刷新后保留。点击**恢复自动选择**可以重新按场景选择。

删除前会列出使用位置，可选择**清除关联并删除**。当前设置保留，清除场景分配后使用通用规则。只有当前使用的规则或选择方式发生变化，场景调整才会暂停战斗；修改其他场景、未使用的通用配置，或换成规则相同的副本不会打断战斗。直接点击**应用**仍会先暂停。原版 JPX 格式不包含场景分配关系，导出**使用中**会导出实际执行的规则。
