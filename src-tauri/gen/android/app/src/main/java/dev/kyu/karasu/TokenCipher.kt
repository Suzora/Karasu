package dev.kyu.karasu

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.GeneralSecurityException
import java.security.InvalidKeyException
import java.security.KeyStore
import java.security.UnrecoverableKeyException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Hand-written; `tauri android init` will not recreate it, restore from git; the key never leaves the Keystore. */
object TokenCipher { // reached from keystore.rs over JNI by name: the proguard keep is load-bearing
    private const val ALIAS = "karasu-secrets"
    private const val IV_LEN = 12
    private const val RETRY_MS = 250L

    private fun store(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun key(): SecretKey {
        (store().getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(
                ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    /** iv || ciphertext+tag; a key that stays unusable is replaced, or no sign-in could ever be saved again. */
    @JvmStatic
    fun seal(plain: ByteArray): ByteArray {
        try {
            return encrypt(plain)
        } catch (e: GeneralSecurityException) {
            if (!keyRefused(e)) throw e
        }
        // A second try first: a busy Keystore reports the same way, and its key still opens what it sealed.
        Thread.sleep(RETRY_MS)
        try {
            return encrypt(plain)
        } catch (e: GeneralSecurityException) {
            if (!keyRefused(e)) throw e
        }
        store().deleteEntry(ALIAS)
        return encrypt(plain)
    }

    /** Whether the Keystore refused the key itself, rather than the operation on it. */
    private fun keyRefused(e: GeneralSecurityException) = e is UnrecoverableKeyException || e is InvalidKeyException

    private fun encrypt(plain: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        return cipher.iv + cipher.doFinal(plain)
    }

    @JvmStatic
    fun open(sealed: ByteArray): ByteArray {
        require(sealed.size > IV_LEN) { "sealed blob too short" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV_LEN))
        return cipher.doFinal(sealed, IV_LEN, sealed.size - IV_LEN)
    }
}
