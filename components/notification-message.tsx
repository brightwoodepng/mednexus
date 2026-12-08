export function NotificationMessage({ message }: { message: string }) {
  return (
    <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
      {message.split(/(\*\*[^*\n]+\*\*)/g).map((part, index) =>
        part.startsWith("**") && part.endsWith("**") ? <strong key={index} className="font-semibold text-foreground">{part.slice(2, -2)}</strong> : part)}
    </p>
  )
}
