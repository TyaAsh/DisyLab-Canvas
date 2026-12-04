export async function readDocumentReference(file: File) {
  if (file.size > 20 * 1024 * 1024) throw new Error('参考文档最大支持 20 MB')
  if (/\.pdf$/i.test(file.name)) {
    const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
    GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
    try {
      const pdf = await task.promise
      if (pdf.numPages > 200) throw new Error('参考 PDF 最多支持 200 页，请先拆分')
      const pages: string[] = []
      for (let page = 1; page <= pdf.numPages; page++) {
        const content = await (await pdf.getPage(page)).getTextContent()
        pages.push(`【第 ${page} 页】\n${content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('')}`)
      }
      if (!pages.join('').replace(/【第 \d+ 页】/g, '').trim()) throw new Error('此 PDF 没有可提取文字，请先 OCR 后再导入')
      return { text: pages.join('\n\n'), pages: pdf.numPages }
    } finally { await task.destroy() }
  }
  if (!/\.(?:txt|md|csv|json)$/i.test(file.name)) throw new Error('支持 PDF、TXT、Markdown、CSV、JSON 文档')
  const text = await file.text()
  if (!text.trim()) throw new Error('文档内容为空')
  if (text.includes('\u0000')) throw new Error('请使用 UTF-8 文本文档')
  return { text, pages: undefined }
}
