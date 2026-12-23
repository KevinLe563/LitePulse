import { useEffect, useRef, useState } from 'react'
import styles from './confirm.module.css'

interface Question {
  title: string
  text: string
  /** The button that goes ahead, such as "Delete 3 videos". */
  action: string
}

type Asked = Question & { answer: (isYes: boolean) => void }

let show: (question: Asked) => void

/** Asks the player before something that can't be undone. */
export function confirm(question: Question): Promise<boolean> {
  return new Promise((answer) => show({ ...question, answer }))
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
      className={styles.dialog}
      aria-labelledby="confirm-title"
      onClose={() => question?.answer(dialog.current?.returnValue === 'yes')}
    >
      <form method="dialog">
        <h2 id="confirm-title">{question?.title}</h2>
        <p className="quiet">{question?.text}</p>
        <div className={styles.buttons}>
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
