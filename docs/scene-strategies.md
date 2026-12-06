# Battle strategies

Open **Configs → Battle strategies** and select a world. Expand a persona to see its equipment sets. Each row shows the linked config or **Use style and scene rules**. Click a set to open its editor below the list. Choose a config and click **Save**, or choose **Use style and scene rules** and save to remove the link. Equipping a linked set in the game activates its config.

Below the set editor, choose a style to see its scene assignments. In automatic mode, unbound sets of that style share these assignments within the selected world. For example, choose one config for Arena and another for Item World to use different rules with the same set.

Persistent shows General, Arena, Item World, Encounter, and Grindfest. Ring of Blood uses the detected style’s native Colosseum rules if present, then its General rules. Isekai shows General, Arena, Item World, Tower, and Grindfest. Each picker lists saved rules for that style and world, including groups from multi-mode files.

Automatic selection follows the detected style in the current world: scene rules first, then that style's General rules. Settings in another style's saved rules do not override detection. Each world/style/scene has one assignment; saving, adding or sorting other copies does not replace it.

To switch between DW Mage and Staff, save both General groups in **My configs**. If **Fixed rules** is displayed, choose **Switch to auto**. Click **Apply** on the DW Mage group, then **Apply** on the Staff group. After a persona or equipment change, Arena uses the detected style’s Arena rules if present, then its General rules.

In automatic mode, click **Apply** on the General group you want as the default for its style. You can choose a different strategy for a specific scene under **Battle strategies**.

Wind and electric staff sets on one Isekai persona both use the Staff assignment for the current scene, including Tower. To use the same rules for both sets, leave the strategy’s element on automatic. The element then follows the set’s highest spell damage bonus. An explicit element such as Wind applies to both sets while those rules are in use.

If Set 1 uses a staff for Arena and Encounter, assign both scenes under Staff. If Set 2 uses NI Mage for Grindfest, assign Grindfest under that style. You can also bind Set 2 to a single-group config. That binding fixes the group for Set 2. Switching back to an unbound Set 1 restores Staff scene selection.

- Changing a picker reveals **Assign** and **Cancel**. **Assign** records the selected rules as a snapshot for that scene; **Cancel** restores the current choice. Neither browsing nor selecting a draft changes battle behavior.
- **Use General rules** removes the scene-specific assignment. General is resolved for the same world and style.
- **No assignment** on General removes its assignment. If neither scene nor General has usable rules, automatic battle pauses with a reason.
- Existing native slots remain available under their resolved strategy names until explicitly replaced or cleared. This preserves existing automatic routing when upgrading.
- **Save** updates the library copy and immediately refreshes any active snapshot or scene assignments using it, keeping your current automatic or fixed mode.
- To use one strategy across every style and scene in this world, choose **More → Fix this group**. In automatic mode, clicking **Apply** on a single-group strategy assigns it to its own style and scene while staying in automatic mode. In fixed mode, **Apply** selects a new fixed group. The fixed choice persists after reload. **Switch to auto** resumes scene routing. Applying a whole file also exits fixed mode.

Each scene shows its strategy directly in the picker; the active scene has an **In use** marker. Desktop rows align labels and controls, while phone controls stack below their labels. Open the picker to read long names in full. The library distinguishes the current strategy from configs assigned to another scene. Deletion lists application records, fixed selections, scene assignments and loadout bindings. **Detach and delete** removes these references atomically and keeps native settings; detached scenes return to General inheritance. Assignment changes pause a battle only when its effective rules or selection change, including other tabs on the same origin or shared primary/alt storage. Other scenes, inactive General rules and identical replacement copies do not interrupt it. Applying fixed rules or a whole battle config pauses the battle first.

Scene assignments belong to the PLUS library. Native JPX exports omit assignment metadata. **Export → In use** exports the actual assigned rules; full/native configuration export keeps the native slots. Custom code still requires confirmation before assignment.

## 简体中文

进入**配置管理 → 场景策略**，选好世界，展开人格即可看到每套装备绑定的配置。未绑定的套装显示**按流派和场景选择**。点一套，在列表下方选配置并点**保存**。要解除绑定，选**按流派和场景选择**再保存。在游戏里换上已绑定的套装时，就会应用对应配置。

在套装编辑区下方选流派，可以分别为竞技场和道具界选一份配置。自动模式下，同世界、同流派的未绑定套装共用这些场景分配。

主世界显示通用、竞技场、道具界、遭遇战和压榨界。浴血擂台（RB）先用当前流派的原生浴血擂台规则，缺少时使用该流派的通用规则。异世界的场景列表以爬塔替代遭遇战。

自动选择按当前世界和识别到的流派，先用当前场景的规则，没有再用同流派的通用规则。其他流派配置中的设置不会覆盖识别结果。每个世界、流派、场景只能分配一份；新增、保存或排序其他副本不会改变分配。

要在双持战法和杖法之间换装，在**我的配置**中导入并保存两组通用规则。如果顶部显示**固定规则**，先点**恢复自动选择**。然后在双持和杖法各自那一行点**应用**。换人格或装备套装后，竞技场优先使用新流派的竞技场专用规则，缺少时使用该流派的通用规则。

自动模式下，同一流派有多份通用配置时，在想设为默认规则的那一行点**应用**。要为某个场景单独选择策略，可以到**场景策略**中分配。

例如，同一人格用 Set 1 杖法打竞技场和遭遇战，用 Set 2 二天战法打压榨界。可以在法杖下分别分配竞技场、遭遇战规则，再到二天战法下分配压榨界规则。也可以把 Set 2 绑定到单组配置。绑定会在使用 Set 2 时固定该组，换回未绑定的 Set 1 即恢复杖法的场景分配。

异世界同一人格的风杖和雷杖都走法杖流派，两套装备在同一战场共用一份场景分配，爬塔也一样。如果两套打法共用规则、只需跟着装备换元素，把规则里的元素设为自动，脚本会按当前套装最高的法术伤害加成选元素。如果规则里明确指定了风，用这份规则时换雷杖也会施放风系法术。

更改选项后才显示**取消**和**分配**，点击**分配**才保存规则；**取消**恢复原选项。选择**使用通用规则**并分配后，恢复使用同世界、同流派的通用策略。通用也未分配且无可用规则时，自动战斗暂停并提示原因。升级后保留原有槽位，明确解除后不再回到该槽位。

桌面横向对齐场景与策略，手机将选项放在场景名下方。当前场景标记**使用中**；长名称可展开查看。

**保存**会同时更新副本以及正在使用或已分配到场景的策略，并保持当前的自动选择或固定模式，无需再去列表外手动更新并应用。若希望本世界的所有流派和场景都使用同一组规则，点**更多 → 固定这组规则**。自动模式下，点击单组策略的**应用**会将其分配给对应流派和场景并保持自动选择。固定模式下，点**应用**会换成所选规则，刷新后保留。点击**恢复自动选择**可以重新按场景选择。

删除前会列出使用位置，可选择**清除关联并删除**。当前设置保留，清除场景分配后使用通用规则。只有当前使用的规则或选择方式发生变化，场景调整才会暂停战斗；修改其他场景、未使用的通用配置，或换成规则相同的副本不会打断战斗。固定规则或应用完整战斗配置会先暂停战斗。原版 JPX 格式不包含场景分配关系，导出**使用中**会导出实际执行的规则。
