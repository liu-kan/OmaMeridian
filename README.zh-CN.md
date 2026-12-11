# OmaMeridian（经线）

[English](README.md) · 简体中文 · [GitHub](https://github.com/liu-kan/OmaMeridian)

OmaMeridian（经线）是 Omarchy 顶栏的多时区时钟和日历插件。每个时钟的地点名称、时间格式和历法独立配置。月历、共享记事和导入的节日日历可离线使用。

## 从 GitHub 安装

需要 Omarchy Shell 和带 ICU、Temporal、SQLite 的 Node.js 26 或更新版本。插件通过 `/usr/bin/node` 启动后端，并使用系统时区数据库处理夏令时。

运行 Omarchy 插件安装命令。如果安装程序询问顶栏位置，选择 `center`。

```sh
omarchy plugin add https://github.com/liu-kan/OmaMeridian.git --enable
```

从 GitHub 安装后，可运行 `omarchy plugin update liuk.timezone-clock` 更新。如果更新后顶栏仍显示旧版本，运行 `omarchy restart shell`。

## 配置时钟和月历

| 操作 | 用途 |
| --- | --- |
| 右键时间、时区或显示名称 | 打开该时钟的设置 |
| 右键日期 | 打开该时钟的月历 |
| 在月历里点击日期 | 查看这一天的节日和记事，或添加新记事 |

在时钟设置中可选择时区、显示名称、12 或 24 小时制，以及隐藏时区、显示缩写或显示 UTC 偏移。开启「显示日期」后，可选择主历法和一个可选的副历法。月历按主历法翻月，副历法在日期格第二行显示。打开月历时会选中该时钟时区里的今天。

选了副历法后，可开启「在顶栏显示副历法日期」。这个开关默认关闭，副历法仍会显示在月历里。顶栏的公历日期采用 `YYYY-MM-DD`，农历日期在顶栏和月历里都使用「十一月初三」「闰六月初一」等中文写法。希伯来历、波斯历和伊斯兰民用历分别使用希伯来语、波斯语和阿拉伯语。

## 添加多个时区

编辑 `~/.config/omarchy/shell.json`，把时钟条目加入 `bar.layout.center` 数组。数组里的组件会整体居中。保留已有组件，并为每个时钟填写不同的 `instance` 值。下面是两个时钟条目。

```json
[
  {
    "id": "liuk.timezone-clock",
    "instance": "shanghai",
    "clock": {
      "timeZone": "Asia/Shanghai",
      "label": "上海",
      "showDate": true,
      "primaryCalendar": "gregory",
      "secondaryCalendar": "chinese",
      "showSecondaryOnBar": false
    }
  },
  {
    "id": "liuk.timezone-clock",
    "instance": "los-angeles",
    "clock": {
      "timeZone": "America/Los_Angeles",
      "zoneDisplay": "abbreviation"
    }
  }
]
```

默认使用本地时区（`local`），以 24 小时制显示时间。需要手动配置时，`hourCycle` 取 `"12"` 或 `"24"`，`zoneDisplay` 取 `hidden`、`abbreviation` 或 `offset`。在顶栏拖动时钟可调整顺序，拖离顶栏可移除该实例。也可按 `instance` 从布局数组删除对应条目。

## 共享记事和节日日历

点击月历中的日期后即可查看、添加、编辑或删除记事。各个时钟共用一个本地 SQLite 记事簿，存放在 `$XDG_DATA_HOME/omarchy-timezone-clock/calendar.sqlite`。未设置 `XDG_DATA_HOME` 时使用 `~/.local/share`。记事可在选中日期出现一次，或按选定历法每月、每年重复。遇到不存在的日期时，可选择跳过、提前或顺延。编辑或删除重复记事会作用于整个系列。

在月历或时钟设置中打开「管理日历」，选择本地 `.ics` 文件，点击「预览」，检查结果后点「导入」。可识别的 `RSCALE` 优先使用。未声明 `RSCALE` 的重复规则默认按公历计算。对于未声明或无法识别的历法，可在下拉菜单中手动绑定内置或已导入的自定义历法。固定日期按文件里的日期导入。再次导入同一路径会更新该来源，每个时钟都可独立开关来源。 [节日日历示例](examples/holidays.ics)

导入支持全天和跨日事件、日／周／月／年重复、次数或结束日期、按月或星期筛选、`BYSETPOS`、`RDATE`、`EXDATE` 和单次改期。预览会提示带具体时间或使用了当前不支持的重复规则的文件。

## 自定义历法

在「管理日历」里选择「自定义历法（.json）」，选择规则文件，预览日期换算后导入。导入后可在时钟设置、重复记事和 `.ics` 绑定中选用。 [自定义历法示例](examples/custom-calendar.json)

规则文件需要唯一标识 `id`、以公历表示的纪元日 `epoch`、起始年 `epochYear`，以及由月份名称和长度组成的 `months`。可用 `name` 指定显示名。以下字段也可按需填写。

| 字段 | 用途 |
| --- | --- |
| `locale` | 指定日期数字的区域格式，例如 `fa-IR`。月份名称使用 `months` 中的名称。 |
| `leap` | 当 `年份 - offset` 可被 `every` 整除时置闰。`kind: "month"` 在 `afterMonth` 后插入闰月，`kind: "day"` 给该月增加 `days` 天。 |
| `exceptions` | 为指定年份提供完整月序。闰月代码以 `L` 结尾，例如 `M06L`。 |

## 开发

### 从本地源码安装

在项目根目录运行以下命令，把源码安装到插件目录，并将组件放在顶栏中央区域。

```sh
omarchy plugin validate .
mkdir -p ~/.config/omarchy/plugins/liuk.timezone-clock
cp -r LICENSE manifest.json *.qml Clock.js *.cjs i18n examples ~/.config/omarchy/plugins/liuk.timezone-clock/
omarchy-shell shell rescanPlugins
omarchy plugin enable liuk.timezone-clock --section center --index 1
```

更新本地安装时，重新复制文件，再运行 `omarchy restart shell`。

### 验证

在项目根目录运行以下命令，校验插件、执行自动测试并预览顶栏。

```sh
omarchy plugin validate .
node --test tests/*.test.cjs
omarchy agent look plugin .
```

## 许可证

OmaMeridian 采用 [Apache License 2.0](LICENSE)。
