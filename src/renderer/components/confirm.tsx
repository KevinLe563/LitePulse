import { useEffect, useRef, useState } from 'react'

interface Question {
  title: string
  text: string
  /** The button that goes ahead, such as "Delete 3 videos". */
  action: string
}

type Asked = Question & { answer: (isYes: boolean) => void }

let show: (question: Asked) => void
let lastAnswer: Promise<unknown> = Promise.resolve()

/** Asks the player before something important. A question waits for the answer to the last one. */
export function confirm(question: Question): Promise<boolean> {
  const ask = () => new Promise<boolean>((answer) => show({ ...question, answer }))
  const answer = lastAnswer.then(ask)
  lastAnswer = answer
  return answer
}

/** Has to be in the window once, for `confirm` to work. */
export function ConfirmDialog() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [question, setQuestion] = useState<Asked>()
  useEffect(() => {
    show = (next) => {
      if (!dialog.current) return
      setQuestion(next)
      // Otherwise Escape would give the same answer as last time.
      dialog.current.returnValue = 'no'
      dialog.current.showModal()
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="confirm-title"
      onClose={() => question?.answer(dialog.current?.returnValue === 'yes')}
    >
      <form method="dialog">
        <h2 id="confirm-title">{question?.title}</h2>
        <p>{question?.text}</p>
        <div className="buttons">
          <button type="submit" className="button" value="no">
            Cancel
          </button>
          <button type="submit" className="button danger" value="yes">
            {question?.action}
          </button>
        </div>
      </form>
    </dialog>
  )
}
