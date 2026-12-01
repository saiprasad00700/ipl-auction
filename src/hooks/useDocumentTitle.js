import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

export function useDocumentTitle(title, description) {
  const location = useLocation()
  useEffect(() => {
    const pageTitle = title
      ? (title.toUpperCase().startsWith('SS AUCTION') ? title : `SS AUCTION | ${title}`)
      : document.title
    document.title = pageTitle

    const normalizedPath = location.pathname === '/'
      ? '/'
      : `/${location.pathname.split('/').filter(Boolean).join('/')}`
    const canonicalUrl = `https://ssauction.in${normalizedPath}`

    const setMeta = (selector, attribute, value, createTag, createAttribute) => {
      let element = document.querySelector(selector)
      if (!element) {
        element = document.createElement(createTag)
        element.setAttribute(createAttribute, selector.includes('property=') ? selector.match(/property="([^"]+)"/)[1] : selector.match(/name="([^"]+)"/)[1])
        document.head.appendChild(element)
      }
      element.setAttribute(attribute, value)
    }

    let canonical = document.querySelector('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.appendChild(canonical)
    }
    canonical.href = canonicalUrl

    if (description) {
      const metaDescription = document.querySelector('meta[name="description"]')
      if (metaDescription) metaDescription.setAttribute('content', description)

      setMeta('meta[property="og:url"]', 'content', canonicalUrl, 'meta', 'property')
      setMeta('meta[property="og:title"]', 'content', pageTitle, 'meta', 'property')
      setMeta('meta[property="og:description"]', 'content', description, 'meta', 'property')
      setMeta('meta[name="twitter:url"]', 'content', canonicalUrl, 'meta', 'name')
      setMeta('meta[name="twitter:title"]', 'content', pageTitle, 'meta', 'name')
      setMeta('meta[name="twitter:description"]', 'content', description, 'meta', 'name')
    }
  }, [title, description, location.pathname])
}

export default useDocumentTitle
