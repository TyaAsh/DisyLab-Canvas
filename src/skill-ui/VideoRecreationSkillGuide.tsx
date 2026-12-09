export function VideoRecreationSkillGuide({ compact = false }: { compact?: boolean }) {
  return <div className="recreation-skill-guide">
    <strong>把喜欢的视频，换成你的内容</strong>
    <p>保留原片动作、运镜和节奏，统一替换人物、场景、道具或产品，最后得到一条完整视频。</p>
    <ol>
      <li><b>放入素材</b><span>选一段原视频，说清“把什么换成什么”。可添加多张元素图片，也能从画布点选。</span></li>
      <li><b>确认效果</b><span>核对替换对象与分镜预览，不满意就写修改要求。时长可跟随原片或自定义。</span></li>
      <li><b>制作完整视频</b><span>确认时长、模型和画面后才生成成片；可收起制作台继续工作。</span></li>
    </ol>
    {!compact && <p>例如：把 12 秒样片里的主角换成 Disy 猫猫人、场景换成咖啡店，保留动作，生成 10 秒完整视频。模型会在制作前检查是否支持所需时长与参考素材。</p>}
    <small>进度自动保存在当前画布，可在制作台的“记录”里恢复。图像预览与视频生成分别使用对应模型额度。</small>
  </div>
}
