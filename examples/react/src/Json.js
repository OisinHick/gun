// JSON editor example: shows the fields of the GUN node 'json' and lets the user edit and add them.

import React, { Component }  from 'react'

// Turn the node into a list of {key, val}, without GUN's metadata field '_'.
const formatJson = json =>
  Object.keys(json || {})
    .map(key => ({ key, val: json[key]}))
    .filter(entry => entry.key !== '_')

export default class Json extends Component {
  constructor({gun}) {
    super()
    this.gun = gun.get('json');
    this.state = { newField: '', json: [] }
  }

  componentDidMount() {
    this.gun.on(json => this.setState({ json: formatJson(json) }))
  }

  edit = key => event => {
    event.preventDefault()
    this.gun.get(key).put(event.target.value)
  }
  
  add = event => {
    event.preventDefault()
    if (!this.state.newField) return
    this.gun.get(this.state.newField).put('value')
    this.setState({newField: ''})
  }

  render() {
    return <div>
      <ul>
        {this.state.json.map(({ key, val: value }) =>
          <li key={key}><b>{key}:</b> <input value={value} onChange={this.edit(key)} /></li>
        )}
      </ul>
      <form onSubmit={this.add}>
      <input value={this.state.newField} onChange={event => this.setState({ newField: event.target.value})} />
      <button onClick={this.add}>Add Field</button>
      </form>
    </div>
  }
}
