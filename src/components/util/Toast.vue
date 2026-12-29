<script>
import M from '@materializecss/materialize'

// msgにはファイル名が入る。htmlで渡すと、細工したファイル名に含まれるスクリプトが実行されるため、textを使う
const infoMessage = (msg) => {
  const options = {
    text: msg,
    classes: 'blue-grey lighten-4 black-text'
  }
  M.toast(options)
}

const errorMessage = (msg) => {
  const options = {
    text: msg,
    classes: 'red lighten-1'
  }
  M.toast(options)
}

export { infoMessage, errorMessage }
</script>