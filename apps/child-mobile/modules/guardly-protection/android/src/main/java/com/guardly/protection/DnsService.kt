package com.guardly.protection

import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.VpnService
import android.os.ParcelFileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.util.Locale

class DnsService : VpnService() {
  companion object {
    @Volatile var active = false
    private const val resolver = "10.112.0.2"
  }
  private var tunnel: ParcelFileDescriptor? = null
  @Volatile private var upstreamSocket: DatagramSocket? = null
  private var networkCallback: ConnectivityManager.NetworkCallback? = null
  private var worker: Thread? = null
  private val recentlyBlocked = mutableMapOf<String, Long>()

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    protectionNotification(82, "Guardly website protection")
    if (worker != null) return START_NOT_STICKY
    val connection = getSystemService(ConnectivityManager::class.java)
    // Capture the current network before establishing the VPN. The socket must bypass this tunnel.
    val network = connection.activeNetwork
    val upstream = connection.getLinkProperties(network)?.dnsServers.orEmpty().firstOrNull()
    val descriptor = try {
      Builder().setSession("Guardly DNS").setBlocking(true).setMtu(1500)
        .addAddress("10.112.0.1", 32).addDnsServer(resolver).addRoute(resolver, 32)
        .allowFamily(android.system.OsConstants.AF_INET6).establish()
    } catch (_: Exception) { null }
    if (descriptor == null || upstream == null) {
      descriptor?.close()
      stopSelf()
      return START_NOT_STICKY
    }
    tunnel = descriptor
    val callback = object : ConnectivityManager.NetworkCallback() {
      override fun onLost(lost: Network) {
        if (lost == network) stopSelf()
      }
    }
    connection.registerNetworkCallback(NetworkRequest.Builder()
      .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
      .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build(), callback)
    networkCallback = callback
    worker = Thread {
      try {
        DatagramSocket().use { socket ->
          upstreamSocket = socket
          check(protect(socket))
          network?.bindSocket(socket)
          socket.connect(upstream, 53)
          socket.soTimeout = 1500
          val input = FileInputStream(descriptor.fileDescriptor)
          val output = FileOutputStream(descriptor.fileDescriptor)
          val packet = ByteArray(1500)
          active = true
          while (!Thread.currentThread().isInterrupted) {
            val size = input.read(packet)
            if (size < 0) break
            val reply = replyTo(packet, size, socket)
            if (reply != null) output.write(reply)
          }
        }
      } catch (_: Exception) {
        // Network changes can invalidate the bound resolver. The UI reports the stopped VPN.
      } finally {
        active = false
        stopSelf()
      }
    }.also { it.start() }
    return START_NOT_STICKY
  }

  private fun replyTo(packet: ByteArray, size: Int, socket: DatagramSocket): ByteArray? {
    if (size < 40 || (packet[0].toInt() and 0xff) != 0x45 ||
      packet[9].toInt() != 17 || packet.word(6) and 0x3fff != 0 ||
      packet.word(22) != 53 || packet.word(2) != size ||
      packet.word(24) != size - 20) return null
    val query = packet.copyOfRange(28, size)
    if (query.word(4) != 1 || (query[2].toInt() and 0xf8) != 0) return null
    var cursor = 12
    val labels = mutableListOf<String>()
    while (cursor < query.size) {
      val length = query[cursor++].toInt() and 0xff
      if (length == 0) break
      if (length > 63 || cursor + length > query.size || cursor + length > 255) return null
      val label = query.copyOfRange(cursor, cursor + length).decodeToString()
      if (!label.matches(Regex("[A-Za-z0-9_-]+"))) return null
      labels.add(label)
      cursor += length
    }
    val questionEnd = cursor + 4
    if (labels.isEmpty() || questionEnd > query.size) return null
    val domain = labels.joinToString(".").lowercase(Locale.ROOT)
    val reason = Store.policy(this)?.let { Rules(it, Store.time(this)).domainReason(domain) }
    if (reason != null) {
      val now = System.currentTimeMillis()
      recentlyBlocked.entries.removeAll { now - it.value > 60_000 }
      if (recentlyBlocked.size < 500 && recentlyBlocked.put(domain, now) == null)
        Store.blocked(this, "DOMAIN", domain, reason)
    }
    val answer = if (reason == null) {
      try {
        socket.send(DatagramPacket(query, query.size))
        val result = DatagramPacket(ByteArray(1472), 1472)
        socket.receive(result)
        result.data.copyOf(result.length).takeIf { it.size >= 12 && it.word(0) == query.word(0) }
      } catch (_: java.io.IOException) { null }
    } else null
    val dns = answer ?: query.copyOf(questionEnd).apply {
      this[2] = (0x80 or (query[2].toInt() and 1)).toByte()
      this[3] = (0x80 or if (reason == null) 2 else 3).toByte()
      for (index in 6..11) this[index] = 0
    }
    return ByteArray(28 + dns.size).apply {
      this[0] = 0x45
      putWord(2, this.size)
      this[8] = 64
      this[9] = 17
      packet.copyInto(this, 12, 16, 20)
      packet.copyInto(this, 16, 12, 16)
      val checksum = (0 until 20 step 2).sumOf { word(it) }
      val folded = (checksum and 0xffff) + (checksum ushr 16)
      putWord(10, ((folded and 0xffff) + (folded ushr 16)).inv())
      putWord(20, 53)
      putWord(22, packet.word(20))
      putWord(24, 8 + dns.size)
      // UDP checksums are optional for IPv4. This interface carries only IPv4 DNS packets.
      dns.copyInto(this, 28)
    }
  }

  private fun ByteArray.word(index: Int) = ((this[index].toInt() and 255) shl 8) or (this[index + 1].toInt() and 255)
  private fun ByteArray.putWord(index: Int, value: Int) {
    this[index] = (value ushr 8).toByte()
    this[index + 1] = value.toByte()
  }

  override fun onRevoke() { stopSelf() }

  override fun onDestroy() {
    active = false
    networkCallback?.let { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(it) }
    upstreamSocket?.close()
    tunnel?.close()
    worker?.interrupt()
    super.onDestroy()
  }
}
