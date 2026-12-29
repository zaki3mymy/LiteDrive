<script setup>
import { downloadData, getUrl, list, remove } from 'aws-amplify/storage'
import { toStoragePath } from '../storage'
import { infoMessage, errorMessage } from './util/Toast.vue'
import PreLoader from './util/PreLoader.vue'
import ProgressBar from './util/ProgressBar.vue'
</script>

<template>
  <a class="btn white z-depth-0 black-text dropdown-trigger" :data-target="'more-ope' + objectKey">
    <i class="material-icons">more_horiz</i>
  </a>

  <ul :id="'more-ope' + objectKey" class="dropdown-content">
    <li v-if="!objectKey.endsWith('/')">
      <a class="black-text" @click="downloadObject(objectKey)">
        <i class="material-icons">download</i>download
      </a>
    </li>
    <li v-if="!objectKey.endsWith('/')">
      <a class="black-text modal-trigger" :href="'#copy-link-' + objectKey" @click="copyUrl(objectKey)">
        <i class="material-icons">link</i>copy link
      </a>
    </li>
    <li>
      <a class="black-text modal-trigger" :href="'#delete-object-' + objectKey">
        <i class="material-icons">delete</i>delete
      </a>
    </li>
  </ul>

  <div :id="'copy-link-' + objectKey" class="modal card">
    <div class="card-content">
      <span class="card-title">{{ $t("dialog.title.shared_link") }}</span>
      <div v-show="isLoading">
        <PreLoader></PreLoader>
      </div>
      <div v-show="!isLoading">
        <p>{{ $t("message.copy_shared_link", { key: objectKey }) }}</p>
        <input :id="'copy-link-value-' + objectKey" />
      </div>
    </div>
  </div>

  <div :id="'delete-object-' + objectKey" class="modal card">
    <div class="card-content">
      <span class="card-title">{{ $t("dialog.title.delete") }}</span>
      <p>{{ $t("dialog.confirm.delete", { key: objectKey }) }}</p>
    </div>
    <div class="card-action" style="display: flow-root">
      <button
        class="waves-effect waves-light red lighten-1 btn right modal-close"
        @click="deleteObject(objectKey)"
      >
        {{ $t("dialog.button.delete") }}
      </button>
      <span class="right">&nbsp;</span>
      <button class="waves-effect waves-light blue-grey lighten-3 btn right modal-close">
        {{ $t("dialog.button.cancel") }}
      </button>
    </div>
  </div>
  <ProgressBar :objectKey="objectKey" :progress="progress" :message="$t('progress.downloading')" ref="progressBar"></ProgressBar>
</template>

<script>
import M from '@materializecss/materialize'

export default {
  props: ['objectKey'],
  emits: ['updated'],
  data() {
    return {
      isLoading: false,
      progress: 0,
    }
  },
  methods: {
    downloadObject(objectKey) {
      this.progress = 0
      this.$refs.progressBar.open();

      const onProgress = (progress) => {
        this.progress = Math.round((progress.transferredBytes / progress.totalBytes) * 100)
      }
      const task = downloadData({ path: toStoragePath(objectKey), options: { onProgress } })
      task.result.then(async (result) => {
        // ダウンロード処理
        const blob = await result.body.blob()

        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url

        const filename = objectKey.split('/').slice(-1)[0]
        a.download = filename || 'download'

        const clickHandler = () => {
          setTimeout(() => {
            URL.revokeObjectURL(url)
            a.removeEventListener('click', clickHandler)

            // close progressbar
            this.progress = 0
            this.$refs.progressBar.close();
          }, 150)
        }
        a.addEventListener('click', clickHandler, false)
        a.click()
      })
    },
    copyUrl(objectKey) {
      const vm = this
      vm.isLoading = true
      getUrl({ path: toStoragePath(objectKey) }).then((result) => {
        const elem = document.getElementById(`copy-link-value-${objectKey}`)
        elem.value = result.url.toString()
        elem.addEventListener("click", () => {
          elem.focus()
          elem.select()
          document.execCommand("copy")
          infoMessage("Copied!")
        })

        vm.isLoading = false
      })
    },
    async deleteObject(objectKey) {
      try {
        // removeは「ファイル名/」で始まるオブジェクトがあると、ファイルを残してフォルダの中身を消すため、呼び出す前に中止する
        if (!objectKey.endsWith('/') && (await this.hasSameNameFolder(objectKey))) {
          errorMessage(this.$t("message.same_name_folder_exists", { key: objectKey }))
          return
        }

        // フォルダの中身を消せなくてもremoveは例外を投げないので、onProgressで失敗を受け取る
        const failed = []
        const onProgress = (progress) => failed.push(...(progress.failed ?? []))
        await remove({ path: toStoragePath(objectKey), options: { onProgress } })
        if (failed.length > 0) throw new Error(JSON.stringify(failed))

        infoMessage(this.$t("message.deleted_object", { key: objectKey }))
        this.$emit('updated')
      } catch (err) {
        console.error(err)
        errorMessage(this.$t("message.delete_failed"))
      }
    },
    async hasSameNameFolder(objectKey) {
      const { items } = await list({
        path: toStoragePath(`${objectKey}/`),
        options: { pageSize: 1 }
      })
      return items.length > 0
    }
  },
  mounted() {
    M.AutoInit()
  }
}
</script>