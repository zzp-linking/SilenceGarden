import type { Component } from 'vue'
import {
  CodeOutlined,
  CompassOutlined,
  FileSearchOutlined,
  FireOutlined
} from '@ant-design/icons-vue'

/** 单张新会话引导卡片定义（纯前端静态配置，保持黑盒无感体验）。 */
export interface StarterPromptItem {
  id: string
  title: string
  summary: string
  prompt: string
  icon: Component
  accentClass: string
}

/** 面向终端用户的新会话 4 类典型场景引导卡片，点击仅填入输入框由用户手动修改并发送。 */
export const STARTER_PROMPTS: ReadonlyArray<StarterPromptItem> = [
  {
    id: 'travel',
    title: '定制旅行与美食路线',
    summary: '梳理出行偏好，规划顺路景点、地道吃喝与交通住宿',
    prompt: '五一想去杭州玩 3 天，希望帮忙规划顺路的景点路线、地道特色美食和交通住宿建议。',
    icon: CompassOutlined,
    accentClass: 'accent-travel'
  },
  {
    id: 'frontend',
    title: '前端技术与疑难排查',
    summary: '涵盖 Vue 3、TypeScript、样式布局与构建工程实践',
    prompt: 'Vue 3 中 reactive 对象解构为什么会失去响应式？请结合 Pinia 的 storeToRefs 和 TypeScript 给出最佳实践示例。',
    icon: CodeOutlined,
    accentClass: 'accent-frontend'
  },
  {
    id: 'research',
    title: '行业调研与对比研报',
    summary: '自动拆解研究步骤，多方核验对比并产出结构化报告',
    prompt: '请系统调研当前主流开源 AI Agent 开发框架的架构差异与企业选型建议，按核心维度对比并给出可落地的评估报告。',
    icon: FileSearchOutlined,
    accentClass: 'accent-research'
  },
  {
    id: 'culinary',
    title: '美味菜谱与营养搭配',
    summary: '手把手教做菜、科学规避食材禁忌，并支持导出精美 PDF',
    prompt: '想学一道适合减脂期又快手的黑椒牛柳做法，顺便帮我分析配菜营养搭配和食材禁忌，并整理成适合保存打印的精美食谱 PDF。',
    icon: FireOutlined,
    accentClass: 'accent-culinary'
  }
]
