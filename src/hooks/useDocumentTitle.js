import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

export function useDocumentTitle(title, description) {
  const location = useLocation()
  useEffect(() => {
    if (title) {
      document.title = title.toUpperCase().startsWith('SS AUCTION') ? title : `SS AUCTION | ${title}`
    }
    const normalizedPath = location.pathname === '/'
      ? '/'
      : `/${location.pathname.split('/').filter(Boolean).join('/')}`
    const canonicalUrl = `https://ssauction.in${normalizedPath}`
    let canonical = document.querySelector('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.appendChild(canonical)
    }
    canonical.href = canonicalUrl
    if (description) {
      let metaDescription = document.querySelector('meta[name="description"]')
      if (metaDescription) {
        metaDescription.setAttribute('content', description)
      } else {
        metaDescription = document.createElement('meta')
        metaDescription.name = 'description'
        metaDescription.content = description
        document.head.appendChild(metaDescription)
      }
    }
  }, [title, description, location.pathname])
}

export default useDocumentTitle
