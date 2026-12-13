/** 파일을 저장합니다. iPhone에서는 공유 시트(파일에 저장)를, 그 밖에서는 다운로드를 씁니다. */
export async function saveFile(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type })
  const coarse = matchMedia('(pointer: coarse)').matches
  if (coarse && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
