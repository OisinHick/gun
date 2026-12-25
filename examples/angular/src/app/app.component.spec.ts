import { TestBed, async } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NgPipesModule } from 'ngx-pipes';

import { AppComponent } from './app.component';
import { GunDb } from './gun.service';

describe('AppComponent', () => {
  beforeEach(async(() => {
    TestBed.configureTestingModule({
      declarations: [
        AppComponent
      ],
      imports: [FormsModule, NgPipesModule],
      providers: [GunDb]
    }).compileComponents();
  }));

  it('should create the app', async(() => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.debugElement.componentInstance;
    expect(app).toBeTruthy();
  }));

  it('should show the todo form', async(() => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const input = fixture.debugElement.nativeElement.querySelector('input');
    expect(input.placeholder).toEqual('New TODO');
  }));
});
