import { postForm } from '../api.js'

/**
 * Résout Agence + Utilisateur depuis la colonne Intermediaire des fichiers
 * RMA traités, via UserSI_Actifs_FINAL.xlsx (côté backend).
 * files: tableau de { name, url } ou de File.
 */
export async function identifyRmaFiles(files, referenceFile = null) {
  if (!files?.length) return []
  const form = new FormData()
  for (const item of files) {
    if (item instanceof File) {
      form.append('files', item)
    } else if (item?.url) {
      const resp = await fetch(item.url)
      if (!resp.ok) continue
      const blob = await resp.blob()
      form.append('files', new File([blob], item.name || 'fichier.xlsx', {
        type: blob.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }))
    }
  }
  if (referenceFile instanceof File) form.append('reference', referenceFile)
  const data = await postForm('/api/rma/identify', form)
  return data.files || []
}
