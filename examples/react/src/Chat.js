// Chat example: messages are stored in GUN under 'chat', keyed by time plus random text.
// The user name is remembered in the `alias` cookie.

import React, { Component }  from 'react'
import Gun from 'gun/gun'

// Turn the {key: message} object into a list sorted by time, with a readable date in whenFmt.
const formatMsgs = msgs => Object.keys(msgs)
  .map(key => ({ key, ...msgs[key] }))
  .filter(message => Boolean(message.when) && message.key !== '_')
  .sort((a, b) => a.when - b.when)
  .map(message => ((message.whenFmt = new Date(message.when).toLocaleString().toLowerCase()), message))

export default class Chat extends Component {
  constructor({gun}) {
    super()
    this.gun = gun.get('chat');
    this.state = {
      newMsg: '',
      name: (document.cookie.match(/alias\=(.*?)(\&|$|\;)/i)||[])[1]||'',
      msgs: {},
    }
  }
  componentWillMount() {
    const tmpState = {}
    this.gun.map().once((msg, key) => {
      tmpState[key] = msg
      this.setState({msgs: Object.assign({}, this.state.msgs, tmpState)})
    })

  }
  send = event => {
    event.preventDefault()
    const who = this.state.name || 'user' + String.random(6)
    this.setState({name: who})
    document.cookie = ('alias=' + who) 
    const when = Date.now()
    const key = `${when}_${String.random(4)}`
    this.gun.get(key).put({
      who,
      when,
      what: this.state.newMsg,
    })
    this.setState({newMsg: ''})
  }
  render() {
    const msgs = formatMsgs(this.state.msgs)
    return <div>
      <ul>
        {msgs.map(msg =>
          <li key={msg.key}><b>{msg.who}:</b> {msg.what}<span className="when">{msg.whenFmt}</span></li>
        )}
      </ul>
      <form onSubmit={this.send}>
      <input value={this.state.name} className="who" onChange={event => this.setState({ name: event.target.value})} />
      <input value={this.state.newMsg} className="what" onChange={event => this.setState({ newMsg: event.target.value})} />
      <button onClick={this.send}>Send</button>
      </form>
    </div>
  }
}
