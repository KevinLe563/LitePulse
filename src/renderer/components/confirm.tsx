import { useEffect, useRef, useState } from 'react'

interface Question {
  title: string
  text: string
  /** The button that goes ahead, such as "Delete 3 videos". */
  action: string
}

let show: (question: Question, onAnswer: (isYes: boolean) => void) => void
let lastAnswer: Promise<unknown> = Promise.resolve()

/** Asks the player before something important. A question waits for the answer to the last one. */
export function confirm(question: Question): Promise<boolean> {
  const ask = () => new Promise<boolean>((resolve) => show(question, resolve))
  const answer = lastAnswer.then(ask)
  lastAnswer = answer
  return answer
}

/** Has to be in the window once, for `confirm` to work. */
export function ConfirmDialog() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [question, setQuestion] = useState<Question>()
  useEffect(() => {
    show = (next, onAnswer) => {
      const { current } = dialog
      if (!current) return
      setQuestion(next)
      // Otherwise Escape would give the same answer as last time.
      current.returnValue = 'no'
      // The player can be faster than React, so this must not wait for it.
      current.onclose = () => onAnswer(current.returnValue === 'yes')
      current.showModal()
    }
  }, [])

  return (
    <dialog ref={dialog} aria-labelledby="confirm-title">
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
