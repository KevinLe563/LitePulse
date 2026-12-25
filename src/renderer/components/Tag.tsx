import styles from './Tag.module.css'

/** A word next to a name that sets it apart. */
export function Tag({ name }: { name: string }) {
  return <span className={styles.tag}>{name}</span>
}
